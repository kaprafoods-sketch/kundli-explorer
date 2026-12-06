/**
 * Privacy-light analytics (Phase 0).
 *
 * Supabase is mocked as NOT configured, so `maybeTrackReturnVisit`'s
 * dedupe gate uses the per-instance in-memory limiter. Covers: the
 * default no-op sink, sink wiring and failure isolation, the prop
 * allowlist / identifier ban, the TTFT timer, the once-per-chart first
 * question rule, the 7-day return rule and its once-per-7-days dedupe.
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
  trackAnalyticsEvent,
  setAnalyticsSink,
  resetAnalyticsSink,
  validateAnalyticsProps,
  createTtftTimer,
  isFirstAiQuestion,
  isReturnVisit,
  maybeTrackReturnVisit,
  RETURN_VISIT_MIN_AGE_MS,
  type AnalyticsEventName,
  type AnalyticsProps,
} from "@/lib/analytics";
import { resetRateLimits } from "@/lib/rateLimit";

const DAY_MS = 24 * 60 * 60 * 1000;
const T0 = new Date("2026-12-06T00:00:00Z").getTime();

type Captured = [AnalyticsEventName, AnalyticsProps];
let captured: Captured[] = [];

beforeEach(() => {
  captured = [];
  resetAnalyticsSink();
  resetRateLimits();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(T0));
});

afterEach(() => {
  resetAnalyticsSink();
  resetRateLimits();
  vi.useRealTimers();
});

function capturingSink() {
  setAnalyticsSink({
    track: (event, props) => {
      captured.push([event, props]);
    },
  });
}

describe("trackAnalyticsEvent — sink", () => {
  it("does nothing (and does not throw) with the default no-op sink", () => {
    expect(() => trackAnalyticsEvent("onboarding_completed")).not.toThrow();
    expect(captured).toEqual([]);
  });

  it("delivers the event and props to a wired sink", () => {
    capturingSink();
    trackAnalyticsEvent("onboarding_completed");
    trackAnalyticsEvent("ai_first_token_ms", { ms: 812 });
    expect(captured).toEqual([
      ["onboarding_completed", {}],
      ["ai_first_token_ms", { ms: 812 }],
    ]);
  });

  it("never throws when the sink throws or rejects", async () => {
    setAnalyticsSink({
      track: () => {
        throw new Error("sink exploded");
      },
    });
    expect(() => trackAnalyticsEvent("return_7d")).not.toThrow();

    setAnalyticsSink({
      track: async () => {
        throw new Error("async sink exploded");
      },
    });
    expect(() => trackAnalyticsEvent("return_7d")).not.toThrow();
    // Flush microtasks so the sink's rejection handler runs (fake timers
    // are active, so a real setTimeout would never fire). An unhandled
    // rejection would fail the run.
    await Promise.resolve();
    await Promise.resolve();
  });

  it("resetAnalyticsSink restores the no-op sink", () => {
    capturingSink();
    trackAnalyticsEvent("return_7d");
    expect(captured).toHaveLength(1);
    resetAnalyticsSink();
    trackAnalyticsEvent("return_7d");
    expect(captured).toHaveLength(1);
  });
});

describe("validateAnalyticsProps — privacy rule", () => {
  it("accepts every event with its allowed props", () => {
    expect(() => validateAnalyticsProps("onboarding_completed", {})).not.toThrow();
    expect(() => validateAnalyticsProps("chart_first_ai_question", {})).not.toThrow();
    expect(() => validateAnalyticsProps("ai_first_token_ms", { ms: 0 })).not.toThrow();
    expect(() => validateAnalyticsProps("ai_first_token_ms", { ms: 12_345 })).not.toThrow();
    expect(() => validateAnalyticsProps("return_7d", {})).not.toThrow();
  });

  it("rejects an unknown event", () => {
    expect(() => validateAnalyticsProps("chart_opened", {})).toThrow(/unknown analytics event/);
  });

  it("rejects any prop on a no-prop event", () => {
    expect(() => validateAnalyticsProps("onboarding_completed", { ms: 1 })).toThrow(
      /unexpected prop/
    );
    expect(() => validateAnalyticsProps("return_7d", { returning: true })).toThrow(
      /unexpected prop/
    );
  });

  it("rejects identifier-shaped keys even if the event allowed extra props", () => {
    const badKeys = [
      "chartId",
      "ownerToken",
      "ip",
      "name",
      "email",
      "dob",
      "birthDate",
      "lat",
      "lon",
      "userId",
      "session",
    ];
    for (const key of badKeys) {
      expect(() => validateAnalyticsProps("ai_first_token_ms", { ms: 1, [key]: "x" })).toThrow(
        /forbidden analytics prop key/
      );
    }
  });

  it("rejects a non-integer, negative or non-number ms", () => {
    expect(() => validateAnalyticsProps("ai_first_token_ms", { ms: "812" })).toThrow(
      /non-negative integer/
    );
    expect(() => validateAnalyticsProps("ai_first_token_ms", { ms: -1 })).toThrow(
      /non-negative integer/
    );
    expect(() => validateAnalyticsProps("ai_first_token_ms", { ms: 1.5 })).toThrow(
      /non-negative integer/
    );
    expect(() => validateAnalyticsProps("ai_first_token_ms", {})).toThrow(
      /missing required prop/
    );
  });

  it("trackAnalyticsEvent drops invalid events instead of sending them", () => {
    capturingSink();
    trackAnalyticsEvent("ai_first_token_ms", { ms: 100, chartId: "abc" });
    trackAnalyticsEvent("onboarding_completed", { name: "Aarav" });
    expect(captured).toEqual([]);
  });
});

describe("createTtftTimer", () => {
  it("reports elapsed ms on the first mark only", () => {
    const ttft = createTtftTimer(1_000);
    expect(ttft.markFirstToken(1_812)).toBe(812);
    expect(ttft.markFirstToken(2_000)).toBeNull();
    expect(ttft.markFirstToken(3_000)).toBeNull();
  });

  it("clamps a negative elapsed time to 0", () => {
    const ttft = createTtftTimer(2_000);
    expect(ttft.markFirstToken(1_500)).toBe(0);
  });

  it("defaults to Date.now() for start and mark times", () => {
    const ttft = createTtftTimer();
    expect(ttft.markFirstToken()).toBe(0);
  });
});

describe("isFirstAiQuestion — once per chart", () => {
  it("is true only when history loaded and is empty", () => {
    expect(isFirstAiQuestion(true, 0)).toBe(true);
  });

  it("is false when the chart already has messages", () => {
    expect(isFirstAiQuestion(true, 1)).toBe(false);
    expect(isFirstAiQuestion(true, 30)).toBe(false);
  });

  it("is false when the history load failed, even with zero messages seen", () => {
    expect(isFirstAiQuestion(false, 0)).toBe(false);
  });
});

describe("isReturnVisit — 7-day rule", () => {
  it("is true at exactly 7 days and older", () => {
    expect(isReturnVisit(T0 - RETURN_VISIT_MIN_AGE_MS, T0)).toBe(true);
    expect(isReturnVisit(T0 - 30 * DAY_MS, T0)).toBe(true);
  });

  it("is false just under 7 days", () => {
    expect(isReturnVisit(T0 - RETURN_VISIT_MIN_AGE_MS + 1, T0)).toBe(false);
    expect(isReturnVisit(T0 - 6 * DAY_MS, T0)).toBe(false);
  });

  it("is false for a future timestamp or an invalid one", () => {
    expect(isReturnVisit(T0 + DAY_MS, T0)).toBe(false);
    expect(isReturnVisit(NaN, T0)).toBe(false);
    expect(isReturnVisit(Infinity, T0)).toBe(false);
  });
});

describe("maybeTrackReturnVisit — dedupe", () => {
  const old = new Date(T0 - 10 * DAY_MS).toISOString();
  const young = new Date(T0 - 2 * DAY_MS).toISOString();

  it("fires once, then dedupes for 7 days, then fires again", async () => {
    capturingSink();
    expect(await maybeTrackReturnVisit("owner-1", old)).toBe(true);
    expect(captured).toEqual([["return_7d", {}]]);

    // Same owner, same window: no second event.
    expect(await maybeTrackReturnVisit("owner-1", old)).toBe(false);
    expect(captured).toHaveLength(1);

    // 7 days later the window has expired: fires again.
    vi.setSystemTime(new Date(T0 + 7 * DAY_MS));
    expect(await maybeTrackReturnVisit("owner-1", old)).toBe(true);
    expect(captured).toHaveLength(2);
  });

  it("dedupes per owner, not globally", async () => {
    capturingSink();
    expect(await maybeTrackReturnVisit("owner-1", old)).toBe(true);
    expect(await maybeTrackReturnVisit("owner-2", old)).toBe(true);
    expect(captured).toHaveLength(2);
  });

  it("does not fire without an owner token or with a too-young earliest chart", async () => {
    capturingSink();
    expect(await maybeTrackReturnVisit(null, old)).toBe(false);
    expect(await maybeTrackReturnVisit(undefined, old)).toBe(false);
    expect(await maybeTrackReturnVisit("", old)).toBe(false);
    expect(await maybeTrackReturnVisit("owner-1", young)).toBe(false);
    expect(await maybeTrackReturnVisit("owner-1", null)).toBe(false);
    expect(await maybeTrackReturnVisit("owner-1", "not-a-date")).toBe(false);
    expect(captured).toEqual([]);
  });

  it("accepts a numeric earliest timestamp as well as an ISO string", async () => {
    capturingSink();
    expect(await maybeTrackReturnVisit("owner-1", T0 - 10 * DAY_MS)).toBe(true);
    expect(captured).toHaveLength(1);
  });
});
