/**
 * Privacy-light analytics for GRAHA (Phase 0).
 *
 * ── What this is ───────────────────────────────────────────────────────
 * A small event interface with a pluggable sink. The default sink is a
 * no-op: NOTHING leaves the server until Jatin picks an analytics
 * provider and somebody wires it in via `setAnalyticsSink`. Counting
 * happens on our own servers only, and every event is anonymous by
 * construction: props carry no names, no birth details, no chart
 * contents, no IP address and no raw identifiers (no chart id, no owner
 * token). `validateAnalyticsProps` enforces that with an allowlist per
 * event plus a forbidden-key pattern, and `trackAnalyticsEvent` drops
 * (never sends) anything that fails validation.
 *
 * ── The four events ────────────────────────────────────────────────────
 * - onboarding_completed: a chart was created through the wizard.
 *   Fired in `createChartAction`, after a successful persist AND on the
 *   key-free ephemeral path. No props.
 * - chart_first_ai_question: a chart received its first Graha AI
 *   question. Fired in `app/api/graha-ai/route.ts` when the loaded chat
 *   history is empty (see `isFirstAiQuestion`); any earlier question
 *   would appear in the history, so it fires once per chart. No props.
 * - ai_first_token_ms: time from Graha AI request start (the POST
 *   handler entry) to the first streamed token. Reported as the RAW
 *   millisecond value, not bucketed. Fired in the graha-ai route's
 *   stream loop via `createTtftTimer`. Props: `{ ms: number }`.
 * - return_7d: a returning visitor opened a chart whose EARLIEST chart
 *   is at least 7 days old. Fired from the chart page (`after()`, so it
 *   never delays the render). Deduped to at most once per owner per
 *   7 days through the shared rate limiter (see `maybeTrackReturnVisit`).
 *   No props. Ephemeral charts expire after 24h, so they can never
 *   count as a 7-day return.
 *
 * ── Failure behaviour ──────────────────────────────────────────────────
 * Analytics must never break the product. `trackAnalyticsEvent` never
 * throws and never blocks: a throwing or rejecting sink is caught and
 * logged, and the default sink does nothing at all. `maybeTrackReturnVisit`
 * likewise never throws (it returns false on any failure).
 *
 * ── Wiring a provider later ────────────────────────────────────────────
 * Call `setAnalyticsSink` once at server startup with a sink that
 * forwards to the chosen provider. The sink receives only the validated
 * props above, so a provider can never be handed identifiers through
 * this interface.
 */

import { checkRateLimit, rateLimitKey } from "@/lib/rateLimit";

// ── Events ─────────────────────────────────────────────────────────────

export type AnalyticsEventName =
  | "onboarding_completed"
  | "chart_first_ai_question"
  | "ai_first_token_ms"
  | "return_7d";

export type AnalyticsProps = Readonly<Record<string, number | boolean | string>>;

/**
 * Allowed props per event (the privacy allowlist). An event with an
 * empty schema takes no props at all. `ai_first_token_ms` takes only
 * the raw millisecond value.
 */
const EVENT_SCHEMAS: Record<AnalyticsEventName, Record<string, "nonNegativeInteger">> = {
  onboarding_completed: {},
  chart_first_ai_question: {},
  ai_first_token_ms: { ms: "nonNegativeInteger" },
  return_7d: {},
};

/**
 * Keys that must never appear in analytics props, whatever the event.
 * Second layer under the allowlist above: if a future event ever adds a
 * prop, an identifier-shaped key is still rejected here.
 */
const FORBIDDEN_PROP_KEY =
  /token|secret|password|api[-_]?key|\bip\b|email|phone|address|name|dob|birth|latitude|longitude|\blat\b|\blon\b|chart|owner|user|session|uuid|\bid\b/i;

/**
 * Validate an event's props against its allowlist and the forbidden-key
 * rule. Throws on the first violation. Exported for tests; callers
 * should use `trackAnalyticsEvent`, which drops invalid events instead
 * of throwing.
 */
export function validateAnalyticsProps(event: string, props: AnalyticsProps): void {
  const schema = (EVENT_SCHEMAS as Record<string, Record<string, string> | undefined>)[event];
  if (!schema) throw new Error(`unknown analytics event: ${event}`);
  for (const [key, value] of Object.entries(props)) {
    if (FORBIDDEN_PROP_KEY.test(key)) {
      throw new Error(`forbidden analytics prop key: ${key}`);
    }
    const rule = schema[key];
    if (!rule) throw new Error(`unexpected prop for ${event}: ${key}`);
    if (rule === "nonNegativeInteger") {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
        throw new Error(`prop ${key} for ${event} must be a non-negative integer`);
      }
    }
  }
  // Every key in the schema is required: a missing `ms` would send a
  // meaningless ai_first_token_ms event.
  for (const key of Object.keys(schema)) {
    if (!(key in props)) throw new Error(`missing required prop for ${event}: ${key}`);
  }
}

// ── Sink ───────────────────────────────────────────────────────────────

/** A destination for validated events. Receives only what the schemas allow. */
export interface AnalyticsSink {
  track(event: AnalyticsEventName, props: AnalyticsProps): void | Promise<void>;
}

/** Default sink: a no-op. Nothing leaves the server until a provider is wired in. */
const noopSink: AnalyticsSink = { track() {} };

let sink: AnalyticsSink = noopSink;

/**
 * Replace the sink (call once at server startup when a provider is
 * chosen). The sink only ever receives validated, identifier-free props.
 */
export function setAnalyticsSink(next: AnalyticsSink): void {
  sink = next;
}

/** Test-only: restore the default no-op sink. */
export function resetAnalyticsSink(): void {
  sink = noopSink;
}

/**
 * Fire an event. Never throws and never blocks the caller: invalid
 * props are dropped with a warning (props are NOT logged, so a bad
 * caller cannot leak identifiers into logs), and a throwing or
 * rejecting sink is caught the same way.
 */
export function trackAnalyticsEvent(event: AnalyticsEventName, props: AnalyticsProps = {}): void {
  try {
    validateAnalyticsProps(event, props);
  } catch (e) {
    console.warn(
      "[analytics] dropping event with invalid props:",
      event,
      e instanceof Error ? e.message : "unknown error"
    );
    return;
  }
  try {
    const result = sink.track(event, props);
    if (result && typeof (result as Promise<void>).then === "function") {
      (result as Promise<void>).catch((e) => {
        console.warn("[analytics] sink failed:", e);
      });
    }
  } catch (e) {
    console.warn("[analytics] sink threw:", e);
  }
}

// ── Time to first token ────────────────────────────────────────────────

/**
 * Time-to-first-token timer. Created with the request start time; call
 * `markFirstToken()` on each streamed chunk and it returns the elapsed
 * milliseconds for the FIRST chunk only (later calls return null, so a
 * stream can only ever report one TTFT value). Elapsed time is clamped
 * at 0, so a clock skew can never report a negative duration.
 */
export function createTtftTimer(startedAtMs: number = Date.now()): {
  markFirstToken(nowMs?: number): number | null;
} {
  let firstTokenAtMs: number | null = null;
  return {
    markFirstToken(nowMs: number = Date.now()): number | null {
      if (firstTokenAtMs !== null) return null;
      firstTokenAtMs = nowMs;
      return Math.max(0, nowMs - startedAtMs);
    },
  };
}

// ── First AI question (once per chart) ─────────────────────────────────

/**
 * The once-per-chart rule for `chart_first_ai_question`: the graha-ai
 * route loads the chart's chat history before streaming. If that load
 * succeeded and returned zero messages, this is the chart's first
 * question. A failed history load must NOT count as "first" — the chart
 * may already have questions we simply could not read.
 */
export function isFirstAiQuestion(historyLoadedOk: boolean, historyMessageCount: number): boolean {
  return historyLoadedOk && historyMessageCount === 0;
}

// ── 7-day return visit ─────────────────────────────────────────────────

/** A return visit counts when the visitor's earliest chart is this old. */
export const RETURN_VISIT_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** The `return_7d` dedupe window: at most one event per owner per window. */
export const RETURN_VISIT_DEDUPE_WINDOW_MS = RETURN_VISIT_MIN_AGE_MS;

/**
 * Pure age rule: true when `earliestCreatedAtMs` is at least 7 days
 * before `nowMs`. Invalid timestamps (NaN, non-finite) are never a
 * return visit.
 */
export function isReturnVisit(earliestCreatedAtMs: number, nowMs: number = Date.now()): boolean {
  if (!Number.isFinite(earliestCreatedAtMs)) return false;
  return nowMs - earliestCreatedAtMs >= RETURN_VISIT_MIN_AGE_MS;
}

/**
 * Fire `return_7d` when the visitor qualifies, at most once per owner
 * per 7 days. Returns true only when the event was fired.
 *
 * Dedupe reuses the shared rate limiter (`checkRateLimit`, limit 1 per
 * 7-day window) instead of a new table or a cookie: the chart page is a
 * Server Component, and Next.js does not allow setting cookies during
 * Server Component rendering, so a cookie flag is not an option there.
 * The limiter key is hashed before storage by the shared limiter, and
 * the in-memory fallback keeps it in process memory only — the same
 * treatment the graha-ai and create-chart limiters already give owner
 * tokens. This is a dedupe gate, not abuse control: `allowed === true`
 * means "not yet counted in this window", so count it now.
 *
 * Never throws; any failure (limiter unavailable, bad input) returns
 * false and the visit simply goes uncounted.
 */
export async function maybeTrackReturnVisit(
  ownerToken: string | null | undefined,
  earliestCreatedAt: string | number | null | undefined,
  nowMs: number = Date.now()
): Promise<boolean> {
  try {
    if (!ownerToken) return false;
    const earliestMs =
      typeof earliestCreatedAt === "string"
        ? Date.parse(earliestCreatedAt)
        : earliestCreatedAt;
    if (earliestMs === null || earliestMs === undefined) return false;
    if (!isReturnVisit(earliestMs, nowMs)) return false;
    const gate = await checkRateLimit(
      rateLimitKey("return-7d", ownerToken, null),
      1,
      RETURN_VISIT_DEDUPE_WINDOW_MS
    );
    if (!gate.allowed) return false;
    trackAnalyticsEvent("return_7d");
    return true;
  } catch (e) {
    console.warn("[analytics] return_7d check failed:", e);
    return false;
  }
}
