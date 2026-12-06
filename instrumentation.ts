/**
 * instrumentation.ts — runs once at Next.js server startup.
 *
 * Intentionally a no-op. The GEO_TZ_DATA_PATH fix used to live here, but
 * instrumentation.ts is bundled for the Edge Runtime too, and ANY Node.js
 * API in this file (node:module / node:path / node:url / process.cwd)
 * makes `next build` emit Edge Runtime warnings. The fix now lives in
 * lib/geoTzEnv.ts, imported first by the server-only computeChart.ts —
 * see that file for the ordering note.
 */
export async function register() {
  // No-op by design; see lib/geoTzEnv.ts.
}
