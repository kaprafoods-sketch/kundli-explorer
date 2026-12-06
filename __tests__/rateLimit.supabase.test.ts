/**
 * Shared (Supabase-backed) rate limiter path.
 *
 * `@/lib/supabase` is mocked: `isSupabaseConfigured` and `supabase.rpc` are
 * controlled per test. Covers: RPC allowed, RPC blocked with retryAfter,
 * RPC error / throw / timeout / bad shape fall back to the in-memory limiter
 * (which still enforces a limit), and the not-configured path never calling
 * the RPC.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

type RpcResult = { data: unknown; error: { message: string; code?: string } | null };

const mocks = vi.hoisted(() => ({
  configured: true,
  rpc: vi.fn(),
  abortSignal: vi.fn(),
  // What the awaited rpc builder resolves to (or a promise to return as-is).
  next: null as null | (() => Promise<RpcResult>),
}));

vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => mocks.configured,
  supabase: {
    rpc: (...args: unknown[]) => {
      mocks.rpc(...args);
      return {
        abortSignal: (signal: AbortSignal) => {
          mocks.abortSignal(signal);
          return mocks.next ? mocks.next() : Promise.resolve({ data: null, error: null });
        },
      };
    },
  },
  abortSignalAfter: (ms: number) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return { signal: controller.signal, cancel: () => clearTimeout(timer) };
  },
}));

import {
  checkRateLimit,
  resetRateLimits,
  RATE_LIMIT_RPC_TIMEOUT_MS,
} from "@/lib/rateLimit";

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetRateLimits();
  mocks.configured = true;
  mocks.rpc.mockReset();
  mocks.abortSignal.mockReset();
  mocks.next = null;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
  vi.useRealTimers();
});

describe("checkRateLimit with Supabase configured", () => {
  it("calls rate_limit_hit and returns allowed", async () => {
    mocks.next = async () => ({ data: [{ allowed: true, retry_after: 0 }], error: null });
    const r = await checkRateLimit("graha-ai:owner:tok", 10, 60_000);
    expect(r).toEqual({ allowed: true, retryAfter: 0 });
    expect(mocks.rpc).toHaveBeenCalledWith("rate_limit_hit", {
      // The key is SHA-256 hashed before it leaves the process.
      p_key: "3ee93d0696cc7373d5aff3d2327d76d58f7ca513a8b15afa0b56c7b9e0991443",
      p_limit: 10,
      p_window_ms: 60_000,
    });
    expect(mocks.abortSignal).toHaveBeenCalledTimes(1);
    expect(mocks.abortSignal.mock.calls[0][0]).toBeInstanceOf(AbortSignal);
    expect(warn).not.toHaveBeenCalled();
  });

  it("returns blocked with the RPC's retryAfter", async () => {
    mocks.next = async () => ({ data: [{ allowed: false, retry_after: 42 }], error: null });
    const r = await checkRateLimit("k", 10, 60_000);
    expect(r).toEqual({ allowed: false, retryAfter: 42 });
  });

  it("never returns retryAfter < 1 when blocked", async () => {
    mocks.next = async () => ({ data: [{ allowed: false, retry_after: 0 }], error: null });
    const r = await checkRateLimit("k", 10, 60_000);
    expect(r).toEqual({ allowed: false, retryAfter: 1 });
  });

  it("trusts the shared verdict over memory (no local counting on success)", async () => {
    mocks.next = async () => ({ data: [{ allowed: true, retry_after: 0 }], error: null });
    for (let i = 0; i < 5; i++) {
      expect((await checkRateLimit("k", 2, 60_000)).allowed).toBe(true);
    }
  });

  it("falls back to the in-memory limiter when the RPC returns an error", async () => {
    mocks.next = async () => ({
      data: null,
      error: { message: "permission denied", code: "42501" },
    });
    expect((await checkRateLimit("k", 2, 60_000)).allowed).toBe(true);
    expect((await checkRateLimit("k", 2, 60_000)).allowed).toBe(true);
    const blocked = await checkRateLimit("k", 2, 60_000);
    expect(blocked.allowed).toBe(false); // still limited: never fails open
    expect(blocked.retryAfter).toBeGreaterThan(0);
    expect(mocks.rpc).toHaveBeenCalledTimes(3);
    // Warned, but throttled to once.
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).not.toContain("k:");
  });

  it("falls back to memory when the RPC throws", async () => {
    mocks.next = () => Promise.reject(new Error("fetch failed"));
    expect((await checkRateLimit("k", 1, 60_000)).allowed).toBe(true);
    expect((await checkRateLimit("k", 1, 60_000)).allowed).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("falls back to memory on an unexpected response shape", async () => {
    mocks.next = async () => ({ data: [], error: null });
    expect((await checkRateLimit("k", 1, 60_000)).allowed).toBe(true);
    expect((await checkRateLimit("k", 1, 60_000)).allowed).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("falls back to memory when the RPC hangs past the timeout, and aborts it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let seenSignal: AbortSignal | undefined;
    mocks.abortSignal.mockImplementation((s: AbortSignal) => {
      seenSignal = s;
    });
    mocks.next = () => new Promise<RpcResult>(() => {}); // never settles
    expect(RATE_LIMIT_RPC_TIMEOUT_MS).toBeLessThanOrEqual(1500);

    const p = checkRateLimit("k", 1, 60_000);
    // Hashing the key (Web Crypto) resolves off the fake clock; wait for the
    // RPC to actually start before advancing time past the timeout.
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_RPC_TIMEOUT_MS + 1);
    await expect(p).resolves.toEqual({ allowed: true, retryAfter: 0 });
    expect(seenSignal?.aborted).toBe(true);
    expect(String(warn.mock.calls[0]?.[0])).toContain("timeout");

    const p2 = checkRateLimit("k", 1, 60_000);
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(2));
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_RPC_TIMEOUT_MS + 1);
    expect((await p2).allowed).toBe(false);
  });
});

describe("checkRateLimit with Supabase not configured", () => {
  it("uses the in-memory limiter and never calls the RPC", async () => {
    mocks.configured = false;
    expect((await checkRateLimit("k", 2, 60_000)).allowed).toBe(true);
    expect((await checkRateLimit("k", 2, 60_000)).allowed).toBe(true);
    const blocked = await checkRateLimit("k", 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfter).toBeGreaterThan(0);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
