/**
 * geoTzEnv — sets GEO_TZ_DATA_PATH before geo-tz initializes.
 *
 * geo-tz resolves its timezone data as
 * `process.env.GEO_TZ_DATA_PATH || path.join(__dirname, "..", "data")`,
 * but Turbopack mangles its `__dirname` into a bogus `/ROOT/...` path, so
 * every chart render would crash with ENOENT unless the env var is set.
 * An explicitly set GEO_TZ_DATA_PATH env var still takes precedence.
 *
 * This MUST live here — not in instrumentation.ts. instrumentation.ts is
 * bundled for the Edge Runtime too, and ANY Node.js API in it
 * (node:module / node:path / node:url / process.cwd) makes `next build`
 * emit Edge Runtime warnings. This module is imported only by the
 * server-only computeChart.ts, so it never enters the edge bundle and can
 * use require.resolve freely.
 *
 * ORDERING (do not break): computeChart.ts imports this module FIRST,
 * before its `geo-tz` import. ES module evaluation runs this file's body
 * before geo-tz's module body, so the env var is set before geo-tz reads
 * it at import time. If geo-tz is ever imported from anywhere else, that
 * importer must import this module first too.
 */
import { createRequire } from "node:module";
import path from "node:path";

if (!process.env.GEO_TZ_DATA_PATH && process.env.NEXT_RUNTIME !== "edge") {
  try {
    // NOTE: resolve the package entry, not "geo-tz/package.json" — the
    // package's `exports` map does not expose ./package.json.
    const loadCjs = createRequire(path.join(process.cwd(), "package.json"));
    const entry = loadCjs.resolve("geo-tz");
    process.env.GEO_TZ_DATA_PATH = path.join(path.dirname(entry), "..", "data");
  } catch {
    // Package not resolvable (e.g. bundled into a serverless function):
    // fall back to where file tracing puts the data relative to the app root.
    process.env.GEO_TZ_DATA_PATH = path.join(process.cwd(), "node_modules", "geo-tz", "data");
  }
}
