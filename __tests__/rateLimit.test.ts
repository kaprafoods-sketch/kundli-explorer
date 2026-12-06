/**
 * Rate limiter contract for Task P5 (in-memory path).
 *
 * Supabase is mocked as NOT configured, so checkRateLimit uses the
 * per-instance sliding-window limiter. Exercises it with fake timers:
 * allow-until-limit, 429 semantics (allowed=false + retryAfter>0), window
 * expiry, per-key isolation, lockout not extended by hammering, and the
 * identity/IP helpers. The shared (Supabase RPC) path is covered in
 * rateLimit.supabase.test.ts.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => false,
  supabase: {
    rpc: () => {
      throw new Error("rpc must not be called when Supabase is not configured");
    },
  },
  abortSignalAfter: () => ({ signal: new AbortController().signal, cancel: () => {} }),
}));

import {
  checkRateLimit,
  rateLimitKey,
  ipFromHeaders,
  resetRateLimits,
  GRAHA_AI_RATE_LIMIT,
  CREATE_CHART_RATE_LIMIT,
  MAX_GRAHA_MESSAGE_CHARS,
} from "@/lib/rateLimit";

beforeEach(() => {
  resetRateLimits();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-17T00:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

async function hitN(key: string, n: number, limit: number, windowMs: number) {
  for (let i = 0; i < n; i++) await checkRateLimit(key, limit, windowMs);
}

describe("checkRateLimit", () => {
  it("is async (returns a Promise)", () => {
    const p = checkRateLimit("k", 1, 1000);
    expect(p).toBeInstanceOf(Promise);
    return p;
  });

  it("allows up to the limit, then denies with a Retry-After", async () => {
    const { limit, windowMs } = GRAHA_AI_RATE_LIMIT;
    for (let i = 0; i < limit; i++) {
      const r = await checkRateLimit("k", limit, windowMs);
      expect(r.allowed).toBe(true);
      expect(r.retryAfter).toBe(0);
    }
    const blocked = await checkRateLimit("k", limit, windowMs);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfter).toBeGreaterThan(0);
    expect(blocked.retryAfter).toBeLessThanOrEqual(60);
  });

  it("frees slots once the window expires", async () => {
    const { limit, windowMs } = GRAHA_AI_RATE_LIMIT;
    await hitN("k", limit, limit, windowMs);
    expect((await checkRateLimit("k", limit, windowMs)).allowed).toBe(false);

    vi.advanceTimersByTime(windowMs + 1);
    const r = await checkRateLimit("k", limit, windowMs);
    expect(r.allowed).toBe(true);
    expect(r.retryAfter).toBe(0);
  });

  it("frees slots gradually as hits age out (sliding, not fixed window)", async () => {
    const { limit, windowMs } = GRAHA_AI_RATE_LIMIT; // 10 per 60s
    await hitN("k", limit, limit, windowMs);

    // 30s in: all 10 original hits still inside the 60s window → still blocked.
    vi.advanceTimersByTime(30_000);
    expect((await checkRateLimit("k", limit, windowMs)).allowed).toBe(false);

    // 61s in: all 10 original hits aged out → full window available again.
    vi.advanceTimersByTime(31_000);
    for (let i = 0; i < limit; i++) {
      expect((await checkRateLimit("k", limit, windowMs)).allowed).toBe(true);
    }
  });

  it("does not extend the lockout while blocked (denied hits are not recorded)", async () => {
    const { limit, windowMs } = GRAHA_AI_RATE_LIMIT;
    await hitN("k", limit, limit, windowMs);
    await hitN("k", 50, limit, windowMs); // hammer

    vi.advanceTimersByTime(windowMs + 1);
    expect((await checkRateLimit("k", limit, windowMs)).allowed).toBe(true);
  });

  it("tracks keys independently", async () => {
    const { limit, windowMs } = GRAHA_AI_RATE_LIMIT;
    await hitN("alice", limit, limit, windowMs);
    expect((await checkRateLimit("alice", limit, windowMs)).allowed).toBe(false);
    expect((await checkRateLimit("bob", limit, windowMs)).allowed).toBe(true);
  });

  it("retryAfter shrinks as the window elapses", async () => {
    const { limit, windowMs } = GRAHA_AI_RATE_LIMIT;
    await hitN("k", limit, limit, windowMs);
    const first = (await checkRateLimit("k", limit, windowMs)).retryAfter;
    vi.advanceTimersByTime(30_000);
    const later = (await checkRateLimit("k", limit, windowMs)).retryAfter;
    expect(later).toBeLessThan(first);
  });
});

describe("chart-creation limits", () => {
  it("uses 5 per 10 minutes", async () => {
    expect(CREATE_CHART_RATE_LIMIT.limit).toBe(5);
    expect(CREATE_CHART_RATE_LIMIT.windowMs).toBe(10 * 60_000);
    const { limit, windowMs } = CREATE_CHART_RATE_LIMIT;
    for (let i = 0; i < 5; i++) {
      expect((await checkRateLimit("c", limit, windowMs)).allowed).toBe(true);
    }
    expect((await checkRateLimit("c", limit, windowMs)).allowed).toBe(false);
  });
});

describe("rateLimitKey", () => {
  it("prefers the owner token, falls back to IP, then a shared anon bucket", () => {
    expect(rateLimitKey("p", "tok-123", "1.2.3.4")).toBe("p:owner:tok-123");
    expect(rateLimitKey("p", undefined, "1.2.3.4")).toBe("p:ip:1.2.3.4");
    expect(rateLimitKey("p", null, null)).toBe("p:anon");
  });

  it("prefixes keep the two endpoints in separate buckets", async () => {
    const { limit, windowMs } = GRAHA_AI_RATE_LIMIT;
    const aiKey = rateLimitKey(GRAHA_AI_RATE_LIMIT.prefix, "tok", null);
    const chartKey = rateLimitKey(CREATE_CHART_RATE_LIMIT.prefix, "tok", null);
    expect(aiKey).not.toBe(chartKey);
    await hitN(aiKey, limit, limit, windowMs);
    expect((await checkRateLimit(aiKey, limit, windowMs)).allowed).toBe(false);
    expect((await checkRateLimit(chartKey, limit, windowMs)).allowed).toBe(true);
  });
});

describe("ipFromHeaders", () => {
  it("takes the first x-forwarded-for entry", () => {
    const h = new Headers({ "x-forwarded-for": "203.0.113.9, 70.41.3.18" });
    expect(ipFromHeaders(h)).toBe("203.0.113.9");
  });

  it("falls back to x-real-ip", () => {
    const h = new Headers({ "x-real-ip": "198.51.100.7" });
    expect(ipFromHeaders(h)).toBe("198.51.100.7");
  });

  it("returns null when neither header is present", () => {
    expect(ipFromHeaders(new Headers())).toBeNull();
  });
});

describe("message cap constant", () => {
  it("is 2000 chars", () => {
    expect(MAX_GRAHA_MESSAGE_CHARS).toBe(2000);
  });
});
