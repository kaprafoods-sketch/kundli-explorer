import { describe, it, expect } from "vitest";
import { ThinkingLevel } from "@google/genai";
import { GEMINI_MODEL, GEMINI_THINKING_LEVEL } from "@/lib/gemini";

// The tutor's latency is set here, not in the route: the route sends no
// thinking config, so Gemini 3.8-flash used its MEDIUM default and
// one-sentence answers took 1-2 minutes to start (measured in production
// 2026-12-06). LOW is the fastest level this model accepts — thinking cannot
// be turned off on Gemini 3, and MINIMAL is rejected on 3.8-flash. If this
// test fails, someone changed the latency control: re-measure before merging.
describe("gemini tutor config", () => {
  it("uses gemini-3.8-flash", () => {
    expect(GEMINI_MODEL).toBe("gemini-3.8-flash");
  });

  it("caps tutor thinking at LOW", () => {
    expect(GEMINI_THINKING_LEVEL).toBe(ThinkingLevel.LOW);
  });
});
