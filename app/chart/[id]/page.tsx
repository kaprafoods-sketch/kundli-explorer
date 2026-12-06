import { notFound } from "next/navigation";
import { after } from "next/server";
import Link from "next/link";
import { cookies } from "next/headers";
import { supabase, isSupabaseConfigured, abortSignalAfter, SUPABASE_QUERY_TIMEOUT_MS } from "@/lib/supabase";
import { getEphemeralChart, EPHEMERAL_ID_PREFIX } from "@/lib/ephemeralCharts";
import { formatDob } from "@/lib/formatDob";
import type { NatalChart } from "@/lib/astro/computeChart";
import { computeTransits, type TransitPlanet } from "@/lib/astro/transits";
import { suggestQuestions, type SuggestedQuestion } from "@/lib/suggestQuestions";
import type { LifeAreaId } from "@/lib/lifeAreas";
import ChartExplorer from "@/components/chart/ChartExplorer";
import ProfileSwitcher from "@/components/ProfileSwitcher";
import Logo from "@/components/Logo";
import { listMyProfiles } from "@/app/actions/profiles";
import { maybeTrackReturnVisit } from "@/lib/analytics";
import type { ChartRow } from "@/lib/types";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function ChartPage({ params }: Props) {
  const { id } = await params;

  // Key-free path: an `eph_` id lives in the in-memory ephemeral store
  // (created by createChartAction when Supabase is not configured) —
  // check it before any Supabase gate or query.
  let ephemeralRecord: ChartRow | null = null;
  if (id.startsWith(EPHEMERAL_ID_PREFIX)) {
    ephemeralRecord = getEphemeralChart(id);
    if (!ephemeralRecord) notFound();
  }

  // B1: with no Supabase keys there is no database to read — 404 at once
  // instead of touching the network (the old module-scope client threw
  // at import time; the lazy client would otherwise resolve this query
  // to a not-configured error, which lands on the same notFound() below).
  if (!ephemeralRecord && !isSupabaseConfigured()) notFound();

  let record: ChartRow | null = null;
  let error: unknown = null;
  if (ephemeralRecord) {
    // Key-free chart: no database involved at all.
    record = ephemeralRecord;
  } else {
    // M3: the Supabase round-trip can stall indefinitely — postgrest-js
    // sets no default timeout, and `.single()` on a missing row only
    // settles once the transport answers, so a blackholed connection
    // (paused project, unreachable host) hung this handler forever. Abort
    // after SUPABASE_QUERY_TIMEOUT_MS and fall through to notFound().
    // Note: postgrest-js re-throws AbortError instead of converting it to
    // an error result, so the await must be in try/catch.
    const { signal, cancel } = abortSignalAfter(SUPABASE_QUERY_TIMEOUT_MS);
    try {
      const res = await supabase
        .from("Chart")
        .select("*")
        .eq("id", id)
        .abortSignal(signal)
        .single();
      record = res.data as ChartRow | null;
      error = res.error;
    } catch (e) {
      // Timeout (AbortError) or a transport failure: treat as "no chart".
      error = e;
    } finally {
      cancel();
    }
  }
  const jar = await cookies();

  if (error || !record) notFound();

  // Owner check (P3): a chart is viewable only by its owner. `kx_owner` is
  // set at creation time by createChartAction. A leaked /chart/<uuid> link
  // must not expose another person's birth details. Charts with no
  // ownerToken are treated as unowned/shared and stay public.
  // (`/chart/sample` is a static route that takes precedence over this
  // dynamic route, so the sample page never reaches this code.)
  const ownerToken = jar.get("kx_owner")?.value;
  if (record.ownerToken && record.ownerToken !== ownerToken) notFound();

  const chart = record.data as NatalChart;
  // X1: a row whose `data` is null / malformed (manual DB edit, future
  // schema change) used to crash the render below (`chart.meta.name`,
  // `computeTransits(chart.lagnaSign)`). Treat it as "no chart".
  if (
    !chart ||
    typeof chart.lagnaSign !== "number" ||
    !Array.isArray(chart.placements)
  ) {
    console.error("[chart] row has malformed chart data; returning 404:", id);
    notFound();
  }
  const interests = (record.interests ?? []) as LifeAreaId[];

  // ── Merit-based starter chips (Phase 2A) ────────────────────────
  // Transits are computed server-side (sweph is server-only) and passed into the
  // pure ranker; on failure we degrade to dasha + dignity + novelty.
  let transits: TransitPlanet[] | undefined;
  try {
    transits = await computeTransits(chart.lagnaSign, "LAHIRI");
  } catch (e) {
    console.error("[chart] computeTransits failed; ranking without transits:", e);
  }
  // TODO: derive `explored` from this chart's TutorMessage history (which
  // planets/houses the user has already opened) to drive the novelty term.
  // Passing [] for now — the ranker degrades gracefully.
  const suggested: SuggestedQuestion[] = suggestQuestions(
    chart,
    { interests },
    { transits, explored: [] }
  );

  // Load profiles for the switcher (only if the visitor has a token)
  const hasToken = !!jar.get("kx_owner")?.value;
  const profiles: ChartRow[] = hasToken ? await listMyProfiles() : [];

  // ── 7-day return visit (Phase 0 analytics) ────────────────────────
  // `profiles` is this visitor's chart list, newest first, so the last
  // entry is their earliest chart. A return counts when that earliest
  // chart is at least 7 days old. Runs in `after()` so it never delays
  // the page, and only plain values (token, date string) are closed
  // over — request APIs cannot be read inside an `after()` callback in
  // a Server Component. The event is deduped to at most once per owner
  // per 7 days (see lib/analytics.ts). Ephemeral charts expire after
  // 24h, so they can never be a 7-day return; with no profiles there is
  // nothing to count. Analytics failures must never break the page.
  if (hasToken && profiles.length > 0) {
    const earliestCreatedAt = profiles[profiles.length - 1]?.createdAt;
    const visitorToken = jar.get("kx_owner")?.value;
    after(() => {
      void maybeTrackReturnVisit(visitorToken, earliestCreatedAt);
    });
  }

  return (
    <main className="min-h-screen" style={{ background: "var(--bg)" }}>
      <header
        className="sticky top-0 z-30 flex items-center justify-between border-b gap-4"
        style={{
          background: "var(--panel)",
          borderColor: "var(--faint)",
          paddingTop: "calc(10px + var(--safe-top))",
          paddingBottom: 10,
          paddingLeft: "max(16px, var(--safe-left))",
          paddingRight: "max(16px, var(--safe-right))",
        }}
      >
        {/* Logo */}
        <Link
          href="/"
          className="press transition-opacity hover:opacity-70 shrink-0 inline-grid place-items-center"
          aria-label="GRAHA home"
          style={{ minWidth: 44, minHeight: 44 }}
        >
          <Logo size={22} style={{ color: "var(--parchment)" }} />
        </Link>

        {/* Chart meta — center */}
        <div className="flex flex-col items-center min-w-0 flex-1">
          <span className="text-sm font-semibold truncate max-w-[180px]" style={{ color: "var(--parchment)" }}>
            {chart.meta?.name ?? "Chart"}
          </span>
          <span className="text-xs" style={{ color: "var(--muted)" }}>
            {formatDob(record.dob)} · {chart.meta?.tz ?? "—"}
            {chart.meta?.lagnaUncertain && (
              <span className="ml-2 text-xs" style={{ color: "var(--weak)" }}>
                (Lagna uncertain)
              </span>
            )}
          </span>
        </div>

        {/* Profile switcher — right */}
        <div className="shrink-0">
          <ProfileSwitcher currentId={id} profiles={profiles} />
        </div>
      </header>

      <ChartExplorer chart={chart} chartId={id} interests={interests} suggested={suggested} />
    </main>
  );
}
