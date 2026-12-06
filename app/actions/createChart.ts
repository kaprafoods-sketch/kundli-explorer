"use server";

import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { computeChart, type ChartInput } from "@/lib/astro/computeChart";
import {
  createChartInputSchema,
  DEFAULT_CHART_NAME,
} from "@/lib/validation";
import {
  isChartPersistenceConfigured,
  saveEphemeralChart,
} from "@/lib/ephemeralCharts";
import {
  checkRateLimit,
  rateLimitKey,
  ipFromHeaders,
  CREATE_CHART_RATE_LIMIT,
} from "@/lib/rateLimit";
import { trackAnalyticsEvent } from "@/lib/analytics";

// The validation schema lives in lib/validation.ts (plain module): a
// "use server" file may only export async functions, so the zod object
// cannot be defined here (B2).
export type { CreateChartInput } from "@/lib/validation";

/**
 * How long the Supabase insert may take before the wizard gives up with a
 * user-safe error instead of spinning forever. Supabase round-trips have
 * been observed to stall for 120s+ in this environment (see M3); a hung
 * submit is worse than a clear "try again".
 */
const INSERT_TIMEOUT_MS = 20_000;

/** Generic user-safe message for any persistence failure (m4): never raw DB text. */
const SAVE_FAILED_MESSAGE = "We couldn't save your chart. Please try again in a moment.";

async function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("insert-timeout")), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function createChartAction(formData: FormData) {
  // ── Rate limit (P5): at most 5 chart creations per owner token (or client
  // IP when the cookie is absent) per 10 minutes — each call runs the
  // ephemeris and a DB insert. Server actions can't return HTTP headers, so a
  // denied request throws a user-safe error that BirthForm displays exactly
  // like the validation errors below (no Retry-After transport here; the
  // message carries the wait instruction).
  const rlCookieJar = await cookies();
  const rl = await checkRateLimit(
    rateLimitKey(
      CREATE_CHART_RATE_LIMIT.prefix,
      rlCookieJar.get("kx_owner")?.value,
      ipFromHeaders(await headers())
    ),
    CREATE_CHART_RATE_LIMIT.limit,
    CREATE_CHART_RATE_LIMIT.windowMs
  );
  if (!rl.allowed) {
    throw new Error("Too many charts created. Please wait a few minutes and try again.");
  }

  const interests = ((formData.get("interests") as string) || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const depthRaw = (formData.get("depth") as string) || "deep";
  const timeStr = (formData.get("time") as string) || undefined;

  // ── Validate at the server boundary: reject bad input with a clean,
  // user-safe error instead of letting invalid data crash the action. ──
  const parsed = createChartInputSchema.safeParse({
    name: ((formData.get("name") as string) ?? "").trim() || DEFAULT_CHART_NAME,
    date: formData.get("date"),
    time: timeStr,
    timeKnown: formData.get("timeKnown") !== "false",
    lat: parseFloat(formData.get("lat") as string),
    lon: parseFloat(formData.get("lon") as string),
    interests,
    depth: depthRaw === "quick" ? "quick" : "deep",
    intentNote: ((formData.get("intentNote") as string) ?? "").trim() || null,
  });

  if (!parsed.success) {
    // BirthForm catches thrown Errors and displays the message; keep it
    // plain and user-facing — never internals, stack traces, or raw input.
    const message = parsed.error.issues[0]?.message ?? "Please check your details and try again.";
    throw new Error(message);
  }

  const {
    name,
    date: dateStr,
    time: validTime,
    timeKnown,
    lat,
    lon,
    interests: validInterests,
    depth,
    intentNote,
  } = parsed.data;

  const [year, month, day] = dateStr.split("-").map(Number);
  let hour = 12;
  let minute = 0;

  if (timeKnown && validTime) {
    const [h, m] = validTime.split(":").map(Number);
    hour = h;
    minute = m;
  }

  const input: ChartInput = { name, year, month, day, hour, minute, lat, lon, timeKnown };
  const chart = await computeChart(input);

  // Get or create the anonymous owner token (cookie persists 5 years)
  const jar = await cookies();
  let ownerToken = jar.get("kx_owner")?.value;
  if (!ownerToken) {
    ownerToken = crypto.randomUUID();
    jar.set("kx_owner", ownerToken, {
      httpOnly: true,
      path: "/",
      maxAge: 60 * 60 * 24 * 365 * 5,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }

  // ── Key-free path: when Supabase is not configured, the chart is computed
  // by the pure engine above and kept in server memory instead of being
  // persisted — the wizard → chart flow works with no keys at all. The
  // redirect target is the same /chart/[id] route (id prefixed `eph_`); the
  // chart page must check the ephemeral store before Supabase.
  if (!isChartPersistenceConfigured()) {
    const ephemeralId = saveEphemeralChart({
      name,
      dob: chart.meta.dob,
      lat,
      lon,
      tz: chart.meta.tz,
      ayanamsha: chart.meta.ayanamsha,
      data: chart,
      ownerToken,
      interests: validInterests,
      depth,
      intentNote,
    });
    // Analytics (Phase 0): the wizard completed on the key-free path.
    // Fires before the redirect below (redirect throws, so anything
    // after it never runs). No props: the event carries no identifiers.
    trackAnalyticsEvent("onboarding_completed");
    redirect(`/chart/${ephemeralId}`);
  }

  // Lazily import the Supabase client only on the persist path: a static
  // import would throw at module load when the keys are absent (B1) and
  // take the key-free path above down with it.
  const { supabase } = await import("@/lib/supabase");

  let record: { id: string } | null;
  let error: { message: string } | null;
  try {
    ({ data: record, error } = await withTimeout(
      supabase
        .from("Chart")
        .insert({
          name,
          dob: chart.meta.dob,
          lat,
          lon,
          tz: chart.meta.tz,
          ayanamsha: chart.meta.ayanamsha,
          data: chart,
          ownerToken,
          interests: validInterests,
          depth,
          intentNote,
        })
        .select("id")
        .single(),
      INSERT_TIMEOUT_MS
    ));
  } catch (e) {
    // Insert stalled or threw (e.g. the Supabase round-trip hung): fail
    // with the generic message, never the raw error.
    console.error("[createChartAction] insert failed/timed out:", e);
    throw new Error(SAVE_FAILED_MESSAGE);
  }

  if (error) {
    console.error("[createChartAction] insert failed:", error);
    throw new Error(SAVE_FAILED_MESSAGE);
  }

  if (!record) {
    console.error("[createChartAction] insert returned no error but no record.");
    throw new Error(SAVE_FAILED_MESSAGE);
  }

  // Analytics (Phase 0): the wizard completed and the chart persisted.
  // Fires before the redirect below (redirect throws). No props.
  trackAnalyticsEvent("onboarding_completed");

  redirect(`/chart/${record.id}`);
}
