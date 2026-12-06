import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// SERVER-ONLY: this module embeds the Supabase service-role key — never import from "use client" code.

// Server-side only — always uses the service-role key (SUPABASE_SERVICE_KEY).
// There is no anon-key path: every server caller needs full row access.
// (An earlier comment claimed an anon-key fallback when RLS is disabled;
// no such path exists anywhere in the repo — the comment was wrong.)

// The client is built lazily, on first use — never at import time — so a
// deployment without SUPABASE_URL / SUPABASE_SERVICE_KEY still boots and
// serves every key-free surface (/, /chart/sample, /explore-3d,
// /api/transits, /api/graha-ai/check) instead of 500ing at module load.
//
// When the keys are absent, `supabase.from(...)` does NOT throw: it returns
// a stand-in query builder that resolves to `{ data: null, error }` with
// code "SUPABASE_NOT_CONFIGURED". Every existing caller already branches
// on `error` — listMyProfiles returns [], the chart page calls notFound(),
// the graha-ai route returns 404, createChart throws a handled error — so
// all of them degrade gracefully with no call-site change. Callers that
// want an explicit branch can use `isSupabaseConfigured()` instead.

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_KEY?.trim(),
  );
}

const NOT_CONFIGURED_ERROR = {
  message: "Supabase is not configured: set SUPABASE_URL and SUPABASE_SERVICE_KEY.",
  details: "",
  hint: "",
  code: "SUPABASE_NOT_CONFIGURED",
};

const NOT_CONFIGURED_RESULT = { data: null, error: NOT_CONFIGURED_ERROR };

/**
 * Thenable stand-in for a PostgREST query builder. Every chain method
 * (select/eq/order/limit/single/insert/update/delete/abortSignal/…)
 * returns the same object; awaiting it resolves to NOT_CONFIGURED_RESULT.
 * `then`/`catch`/`finally` delegate to a real promise so `await` and
 * `.then(({ error }) => …)` both behave exactly like the real builder.
 */
function createNotConfiguredBuilder(): unknown {
  const builder: object = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") {
          return (
            onfulfilled?: (value: typeof NOT_CONFIGURED_RESULT) => unknown,
            onrejected?: (reason: unknown) => unknown,
          ) => Promise.resolve(NOT_CONFIGURED_RESULT).then(onfulfilled, onrejected);
        }
        if (prop === "catch") {
          return (onrejected?: (reason: unknown) => unknown) =>
            Promise.resolve(NOT_CONFIGURED_RESULT).catch(onrejected);
        }
        if (prop === "finally") {
          return (onfinally?: () => unknown) =>
            Promise.resolve(NOT_CONFIGURED_RESULT).finally(onfinally);
        }
        // Any chain method: ignore args, return the same builder.
        return () => builder;
      },
    },
  );
  return builder;
}

let cachedClient: SupabaseClient | null = null;
let clientInitFailed = false;

/** The configured client, or null when the keys are absent/invalid. Never throws. */
export function getSupabase(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  if (clientInitFailed) return null;
  if (!isSupabaseConfigured()) return null;
  try {
    cachedClient = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_SERVICE_KEY as string,
    );
  } catch (e) {
    // A present-but-malformed URL throws inside createClient; treat it
    // like "not configured" rather than crashing the importing route.
    clientInitFailed = true;
    console.error("[supabase] createClient failed; treating Supabase as unconfigured:", e);
    return null;
  }
  return cachedClient;
}

/**
 * Lazily-built client. Property access creates the real client on first
 * use; with no keys, `.from()` returns the not-configured stand-in above
 * and any other property access throws a clear error.
 */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getSupabase();
    if (client) {
      const value = Reflect.get(client, prop, client);
      return typeof value === "function" ? value.bind(client) : value;
    }
    if (prop === "from") {
      return () => createNotConfiguredBuilder();
    }
    throw new Error(
      "Supabase is not configured: set SUPABASE_URL and SUPABASE_SERVICE_KEY.",
    );
  },
});

/**
 * Default budget for a single Supabase round-trip before the caller gives
 * up (M3). Observed slow-but-successful queries in this environment took
 * ~7.3s, so 10s bounds a stall without false-positiving on slow reads.
 */
export const SUPABASE_QUERY_TIMEOUT_MS = 10_000;

/** An AbortSignal that fires after `ms`, plus a cancel for the happy path. */
export function abortSignalAfter(ms: number): {
  signal: AbortSignal;
  cancel: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, cancel: () => clearTimeout(timer) };
}
