/**
 * Rate limiter for the Graha AI chat endpoint and chart creation (Task P5).
 *
 * Threat model: the Graha AI chat endpoint streams user input to Gemini, so
 * every request is a token bill; without a throttle anyone can run that bill
 * up. `createChartAction` similarly does ephemeris compute + DB inserts.
 * This file bounds both, keyed by `rateLimitKey(prefix, ownerToken, ip)`.
 *
 * ── SHARED LIMITER (Supabase), IN-MEMORY FALLBACK ─────────────────────────
 * On Vercel serverless each request may land on a different (or fresh)
 * instance, so counts kept in process memory effectively never fire. The
 * primary store is therefore Postgres: `checkRateLimit` calls the
 * `rate_limit_hit(p_key, p_limit, p_window_ms)` function (see
 * supabase/migrations/20261206_rate_limit.sql) through the service-role
 * client. That function is a FIXED-window counter: one row per key holding
 * `window_start` + `hits`, reset when the window has elapsed, so all
 * instances share one count. It returns `{ allowed, retry_after }`. Note a
 * fixed window can admit up to 2 × limit across a window boundary, and
 * (unlike the memory limiter) denied hits are counted too; neither matters
 * for abuse prevention.
 *
 * The RPC gets a short budget (RATE_LIMIT_RPC_TIMEOUT_MS). If Supabase is
 * not configured (local dev, tests), or the RPC errors, times out or returns
 * an unexpected shape, the call falls back to the in-process sliding-window
 * limiter below. The limiter never fails open: there is always a limit,
 * at worst a per-instance one. Fallbacks are logged with console.warn,
 * throttled to once per minute per instance, without keys or secrets.
 *
 * Public API: `await checkRateLimit(key, limit, windowMs)` ->
 * `{ allowed, retryAfter }` (retryAfter in seconds, 0 when allowed).
 * ──────────────────────────────────────────────────────────────────────────
 */

// NOTE: `@/lib/supabase` (service-role client) is loaded with a dynamic
// import inside checkRateLimit, never statically: "use client" code
// (GrahaAIChat) imports MAX_GRAHA_MESSAGE_CHARS from this module, and a
// static import would drag the server-only Supabase module into the client
// module graph.
type SupabaseModule = typeof import("@/lib/supabase");

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until the oldest slot frees up (0 when `allowed` is true). */
  retryAfter: number;
}

/** Shared cap for Graha AI chat messages (server-enforced, client-hinted). */
export const MAX_GRAHA_MESSAGE_CHARS = 2000;

/** At most 10 Graha AI requests per owner token (or IP) per 60s. */
export const GRAHA_AI_RATE_LIMIT = { prefix: "graha-ai", limit: 10, windowMs: 60_000 };

/** At most 5 chart creations per owner token (or IP) per 10 minutes. */
export const CREATE_CHART_RATE_LIMIT = { prefix: "create-chart", limit: 5, windowMs: 10 * 60_000 };

// Timestamps (Date.now()) of recent hits, per key. Arrays stay in
// chronological order because hits are always appended.
const buckets = new Map<string, number[]>();

// The longest window any caller has used; the lazy sweep uses it so keys
// whose window fully expired are dropped instead of growing the map forever.
let longestWindowMsSeen = 0;
let checksSinceSweep = 0;
const SWEEP_EVERY = 256;

function sweep(now: number) {
  const cutoff = now - longestWindowMsSeen;
  for (const [key, hits] of buckets) {
    if (hits.length === 0 || hits[hits.length - 1] <= cutoff) {
      buckets.delete(key);
    }
  }
}

/**
 * In-memory sliding-window check (fallback limiter; per instance only).
 * Returns `{ allowed: true, retryAfter: 0 }` and records the hit when the
 * key is under its limit; otherwise returns `{ allowed: false, retryAfter }`
 * without recording the hit, so a blocked caller can't extend its own
 * lockout by hammering.
 */
function checkMemoryRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  if (windowMs > longestWindowMsSeen) longestWindowMsSeen = windowMs;

  const cutoff = now - windowMs;
  const hits = (buckets.get(key) ?? []).filter((t) => t > cutoff);

  if (hits.length >= limit) {
    buckets.set(key, hits); // keep the pruned list
    // Oldest surviving hit is hits[0] (chronological order).
    const retryAfter = Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000));
    return { allowed: false, retryAfter };
  }

  hits.push(now);
  buckets.set(key, hits);

  if (++checksSinceSweep >= SWEEP_EVERY) {
    checksSinceSweep = 0;
    sweep(now);
  }
  return { allowed: true, retryAfter: 0 };
}

/** Budget for the shared-limiter RPC before falling back to memory. */
export const RATE_LIMIT_RPC_TIMEOUT_MS = 1_500;

const FALLBACK_WARN_INTERVAL_MS = 60_000;
let lastFallbackWarnAt = -Infinity;

function warnFallback(reason: string): void {
  const now = Date.now();
  if (now - lastFallbackWarnAt < FALLBACK_WARN_INTERVAL_MS) return;
  lastFallbackWarnAt = now;
  console.warn(
    `[rateLimit] shared limiter unavailable (${reason}); using per-instance in-memory limiter`
  );
}

/** Thrown when the RPC exceeds its budget (also aborts the fetch). */
class RateLimitRpcTimeout extends Error {
  constructor() {
    super("rate_limit_hit timed out");
    this.name = "RateLimitRpcTimeout";
  }
}

/**
 * SHA-256 of the limiter key, so the shared table never stores a raw owner
 * token (which works as a login for saved charts) or a raw IP address.
 * Uses Web Crypto (global in Node 20+) so this module stays client-safe:
 * GrahaAIChat imports MAX_GRAHA_MESSAGE_CHARS from here.
 */
async function hashKey(key: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * One round-trip to `rate_limit_hit`. Resolves to the shared verdict, or
 * throws on error / timeout / unexpected shape so the caller falls back.
 */
async function checkSharedRateLimit(
  { supabase, abortSignalAfter }: SupabaseModule,
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const { signal, cancel } = abortSignalAfter(RATE_LIMIT_RPC_TIMEOUT_MS);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rpc = supabase
      .rpc("rate_limit_hit", { p_key: await hashKey(key), p_limit: limit, p_window_ms: windowMs })
      .abortSignal(signal);
    // Race as well as abort: the signal alone relies on fetch honouring it.
    const { data, error } = await Promise.race([
      rpc,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new RateLimitRpcTimeout()), RATE_LIMIT_RPC_TIMEOUT_MS);
      }),
    ]);
    if (error) throw new Error(`rpc error${error.code ? ` ${error.code}` : ""}`);

    const row: unknown = Array.isArray(data) ? data[0] : data;
    if (
      !row ||
      typeof row !== "object" ||
      typeof (row as { allowed?: unknown }).allowed !== "boolean"
    ) {
      throw new Error("unexpected rpc response");
    }
    const { allowed, retry_after } = row as { allowed: boolean; retry_after?: unknown };
    if (allowed) return { allowed: true, retryAfter: 0 };
    const secs = Number(retry_after);
    return { allowed: false, retryAfter: Number.isFinite(secs) && secs > 0 ? Math.ceil(secs) : 1 };
  } finally {
    cancel();
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Record a hit for `key` and decide whether it is allowed. Uses the shared
 * Supabase limiter when configured, else (or on any RPC failure) the
 * per-instance in-memory limiter. Never throws; never fails open.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  let db: SupabaseModule;
  try {
    db = await import("@/lib/supabase");
  } catch {
    warnFallback("supabase module failed to load");
    return checkMemoryRateLimit(key, limit, windowMs);
  }
  if (!db.isSupabaseConfigured()) {
    return checkMemoryRateLimit(key, limit, windowMs);
  }
  try {
    return await checkSharedRateLimit(db, key, limit, windowMs);
  } catch (e) {
    const reason =
      e instanceof RateLimitRpcTimeout || (e instanceof Error && e.name === "AbortError")
        ? "timeout"
        : e instanceof Error
          ? e.message
          : "unknown error";
    warnFallback(reason);
    return checkMemoryRateLimit(key, limit, windowMs);
  }
}

/**
 * Stable limiter identity: the anonymous `kx_owner` cookie first (survives
 * IP changes, matches chart ownership), then the client IP, then a shared
 * "anon" bucket as a last resort.
 */
export function rateLimitKey(
  prefix: string,
  ownerToken: string | undefined | null,
  ip: string | undefined | null
): string {
  if (ownerToken) return `${prefix}:owner:${ownerToken}`;
  if (ip) return `${prefix}:ip:${ip}`;
  return `${prefix}:anon`;
}

/** Client IP from proxy headers: `x-forwarded-for` first, then `x-real-ip`. */
export function ipFromHeaders(headers: Headers): string | null {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  return realIp || null;
}

/**
 * Test-only escape hatch: clear all in-memory buckets (also resets the
 * sweep state and the fallback-warning throttle). Does not touch Supabase.
 */
export function resetRateLimits(): void {
  buckets.clear();
  lastFallbackWarnAt = -Infinity;
  longestWindowMsSeen = 0;
  checksSinceSweep = 0;
}
