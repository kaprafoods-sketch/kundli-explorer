import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Bundle Swiss Ephemeris data files into serverless functions
  outputFileTracingIncludes: {
    // sweph is listed too as a safety net: it is a native addon loaded at
    // runtime, and if the tracer ever misses it every chart route 500s.
    "/**": ["./ephe/**", "./node_modules/sweph/**", "./node_modules/node-gyp-build/**"],
  },

  // sweph is a native Node addon — must run in Node runtime, not Edge
  // geo-tz is external too: when bundled, Turbopack rewrites its __dirname
  // to "/ROOT/..." and every timezone lookup fails with ENOENT on Vercel.
  serverExternalPackages: ["sweph", "geo-tz"],

  // Silence the turbopack/webpack mismatch warning
  turbopack: {},
};

export default nextConfig;
