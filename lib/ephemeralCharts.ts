/**
 * Ephemeral (key-free) chart store.
 *
 * Keys rule (2026-12-06): Supabase + Gemini keys arrive only at the very
 * end, after the app works without them. Chart creation must therefore not
 * depend on Supabase being configured: when persistence is unavailable,
 * `createChartAction` computes the chart with the pure engine and keeps it
 * here — in server memory, never persisted — then redirects to the same
 * `/chart/[id]` route with an `eph_` id. The chart page must check this
 * store BEFORE its Supabase query (see the coordinator's reconciliation
 * note for the exact chart-page change; the page file belongs to another
 * agent).
 *
 * Limits, by design: entries live only in this server process's memory
 * (a restart or a different serverless instance loses them) and expire
 * after 24h. Ephemeral charts never appear in the profile grid (that list
 * comes from Supabase) and the GRAHA tutor / feedback routes look charts
 * up in Supabase, so those features stay unavailable for ephemeral charts
 * until keys land. The chart itself — placements, dasha, houses — renders
 * fully from the stored row.
 */
import type { ChartRow } from "@/lib/types";

export const EPHEMERAL_ID_PREFIX = "eph_";

/** Ephemeral charts expire after 24h. */
const TTL_MS = 24 * 60 * 60 * 1000;

const store = new Map<string, { row: ChartRow; createdAt: number }>();

function prune(now: number): void {
  for (const [id, rec] of store) {
    if (now - rec.createdAt > TTL_MS) store.delete(id);
  }
}

/**
 * True only when Supabase persistence is configured (both env vars
 * present and non-empty). Presence only — values are never read here.
 * (Mirrors `isSupabaseConfigured()` in lib/supabase.ts; this copy keeps
 * the create-chart flow independent of that module at import time, so the
 * key-free path works even if the lazy-client fix ever regresses.)
 */
export function isChartPersistenceConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_KEY?.trim()
  );
}

/** Store a computed chart row in memory; returns its `/chart/<id>` id. */
export function saveEphemeralChart(row: Omit<ChartRow, "id" | "createdAt">): string {
  prune(Date.now());
  const id = `${EPHEMERAL_ID_PREFIX}${crypto.randomUUID()}`;
  store.set(id, {
    row: { ...row, id, createdAt: new Date().toISOString() },
    createdAt: Date.now(),
  });
  return id;
}

/** Look up an ephemeral chart row by id; null when unknown or expired. */
export function getEphemeralChart(id: string): ChartRow | null {
  const rec = store.get(id);
  if (!rec) return null;
  if (Date.now() - rec.createdAt > TTL_MS) {
    store.delete(id);
    return null;
  }
  return rec.row;
}
