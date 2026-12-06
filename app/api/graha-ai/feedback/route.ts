import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  supabase,
  isSupabaseConfigured,
  abortSignalAfter,
  SUPABASE_QUERY_TIMEOUT_MS,
} from "@/lib/supabase";

export const runtime = "nodejs";

/**
 * Per-message feedback capture for GRAHA AI.
 *
 * GUARDRAIL: this data is for analytics, KB-gap flagging, and a future fine-tune
 * dataset ONLY. Nothing here conditions or optimizes model responses — doing so
 * would train toward generic Barnum statements, which the KB architecture
 * deliberately avoids.
 *
 * TODO (robustness): correlate feedback to a specific message id returned by the
 * /api/graha-ai stream. For v1 we update the most-recent assistant row for the
 * chart, which is correct because feedback is given immediately after a reply.
 */

const VALID_RATING = new Set(["true", "not_quite"]);
const VALID_REASON = new Set(["too_generic", "doesnt_match", "too_vague"]);

export async function POST(req: NextRequest) {
  let body: {
    chartId?: string;
    content?: string;
    rating?: string;
    ratingReason?: string;
    useful?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { chartId, rating, ratingReason, useful } = body;

  if (!chartId || typeof chartId !== "string") {
    return NextResponse.json({ error: "Missing chartId" }, { status: 400 });
  }
  if (rating !== undefined && !VALID_RATING.has(rating)) {
    return NextResponse.json({ error: "Invalid rating" }, { status: 400 });
  }
  if (ratingReason !== undefined && ratingReason !== null && !VALID_REASON.has(ratingReason)) {
    return NextResponse.json({ error: "Invalid ratingReason" }, { status: 400 });
  }
  // X2: `useful` was never type-checked — a non-boolean value was passed
  // straight into the update payload.
  if (useful !== undefined && typeof useful !== "boolean") {
    return NextResponse.json({ error: "Invalid useful" }, { status: 400 });
  }

  // B1: with no Supabase keys there is no database to write feedback to.
  // 503 (not a crash at import time, not a hang) — the keys arrive at the
  // end; until then feedback is unavailable, not broken.
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Feedback is temporarily unavailable" },
      { status: 503 },
    );
  }

  // X3: same stall class as M3 — a present-but-unreachable database hung
  // these queries indefinitely (postgrest-js has no default timeout).
  // One budget for the whole handler; an abort lands in the catch below.
  const { signal, cancel } = abortSignalAfter(SUPABASE_QUERY_TIMEOUT_MS);
  try {
    return await handleFeedback({ chartId, rating, ratingReason, useful, signal });
  } catch (e) {
    console.error("[feedback] database request failed:", e);
    return NextResponse.json(
      { error: "Could not save feedback. Please try again." },
      { status: 500 },
    );
  } finally {
    cancel();
  }
}

async function handleFeedback({
  chartId,
  rating,
  ratingReason,
  useful,
  signal,
}: {
  chartId: string;
  rating?: string;
  ratingReason?: string | null;
  useful?: boolean;
  signal: AbortSignal;
}) {

  // Owner check (P3): only the chart's owner may rate its assistant
  // messages. The TutorMessage lookup below keys off an unguessable-but-
  // leakable chartId, so authorize against the chart's ownerToken first.
  // Same 404 as "no message to rate" — no existence oracle.
  const ownerToken = (await cookies()).get("kx_owner")?.value;
  const { data: chart, error: chartErr } = await supabase
    .from("Chart")
    .select("ownerToken")
    .eq("id", chartId)
    .abortSignal(signal)
    .single();
  if (
    chartErr ||
    !chart ||
    (chart.ownerToken && chart.ownerToken !== ownerToken)
  ) {
    return NextResponse.json({ error: "No assistant message to rate" }, { status: 404 });
  }

  // Most recent assistant message for this chart.
  const { data: rows, error: selErr } = await supabase
    .from("TutorMessage")
    .select("id, role")
    .eq("chartId", chartId)
    .eq("role", "assistant")
    .order("createdAt", { ascending: false })
    .limit(1)
    .abortSignal(signal);

  if (selErr) {
    // m4: raw Supabase error text (constraint names, connection details)
    // must not reach the client — log it server-side, return generic.
    console.error("[feedback] TutorMessage lookup failed:", selErr);
    return NextResponse.json(
      { error: "Could not save feedback. Please try again." },
      { status: 500 },
    );
  }
  const target = rows?.[0];
  if (!target || target.role !== "assistant") {
    return NextResponse.json({ error: "No assistant message to rate" }, { status: 404 });
  }

  const update: Record<string, unknown> = {};
  if (rating !== undefined) update.rating = rating;
  if (ratingReason !== undefined) update.ratingReason = ratingReason ?? null;
  if (useful !== undefined) update.useful = useful;

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const { error: updErr } = await supabase
    .from("TutorMessage")
    .update(update)
    .eq("id", target.id)
    .abortSignal(signal);

  if (updErr) {
    // m4: see above — generic message to the client, raw error in the log.
    console.error("[feedback] TutorMessage update failed:", updErr);
    return NextResponse.json(
      { error: "Could not save feedback. Please try again." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
