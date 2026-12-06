/**
 * Direct tests for the shipped chart engine (M2).
 *
 * `engine.test.ts` duplicates the computation inline with raw sweph; these
 * tests assert the same reference placements against the real
 * `computeChart` — plus the engine-boundary validation (m9) and the
 * ephemeris-failure guard.
 *
 * Reference birth: 1985-01-01, 08:00 local, New Delhi (28.6139°N, 77.2090°E).
 * Expected values verified against AstroSage and Jagannatha Hora
 * (Lahiri ayanamsha, whole-sign) — same reference as engine.test.ts.
 */

import { describe, it, expect } from "vitest";
import { computeChart, type ChartInput } from "@/lib/astro/computeChart";

const REF: ChartInput = {
  name: "Reference",
  year: 1985,
  month: 1,
  day: 1,
  hour: 8,
  minute: 0,
  lat: 28.6139,
  lon: 77.209,
  timeKnown: true,
};

const EXPECTED: Record<string, { sign: number; house: number; nakshatra?: string }> = {
  sun: { sign: 9, house: 1 },
  moon: { sign: 1, house: 5, nakshatra: "ashwini" },
  mars: { sign: 11, house: 3 },
  mercury: { sign: 8, house: 12 },
  jupiter: { sign: 9, house: 1 },
  venus: { sign: 11, house: 3 },
  saturn: { sign: 8, house: 12 },
  rahu: { sign: 2, house: 6 },
  ketu: { sign: 8, house: 12 },
  lagna: { sign: 9, house: 1 },
};

describe("computeChart — reference chart 1985-01-01 08:00 New Delhi", () => {
  it("returns the reference placements (Lahiri, whole-sign)", async () => {
    const chart = await computeChart(REF);
    expect(chart.lagnaSign).toBe(9);
    expect(chart.placements).toHaveLength(10); // 9 grahas + lagna
    expect(chart.navamsha).toHaveLength(10);
    for (const [body, exp] of Object.entries(EXPECTED)) {
      const p = chart.placements.find((x) => x.body === body);
      expect(p, `missing placement for ${body}`).toBeDefined();
      expect(p!.signNum).toBe(exp.sign);
      expect(p!.house).toBe(exp.house);
      if (exp.nakshatra) expect(p!.nakshatra).toBe(exp.nakshatra);
    }
  });

  it("resolves the timezone and UTC time for Delhi", async () => {
    const chart = await computeChart(REF);
    expect(chart.meta.tz).toBe("Asia/Kolkata");
    expect(chart.meta.tobUTC).toBe("1985-01-01T02:30:00.000Z");
    expect(chart.meta.dob).toBe("1985-01-01T08:00");
    expect(chart.meta.ayanamsha).toBe("LAHIRI");
  });

  it("reports a Lahiri ayanamsha in range", async () => {
    const chart = await computeChart(REF);
    expect(chart.meta.ayanamshaValue).toBeGreaterThan(22.5);
    expect(chart.meta.ayanamshaValue).toBeLessThan(25);
  });

  it("builds a dasha timeline starting with the Moon's nakshatra lord", async () => {
    const chart = await computeChart(REF);
    expect(chart.dasha.order).toHaveLength(9);
    expect(chart.dasha.timeline.length).toBeGreaterThan(0);
    expect(chart.dasha.timeline[0].lord).toBe("ketu"); // Moon in Ashwini → Ketu
    expect(chart.dasha.current.maha.lord).toBeTruthy();
    expect(chart.dasha.current.antars).toHaveLength(9);
  });
});

describe("computeChart — input validation at the engine boundary (m9)", () => {
  it("rejects Feb 30 with an explicit error", async () => {
    await expect(
      computeChart({ ...REF, year: 2021, month: 2, day: 30 })
    ).rejects.toThrow(/not a real calendar date/);
  });

  it("rejects month 13", async () => {
    await expect(computeChart({ ...REF, month: 13 })).rejects.toThrow(
      /invalid birth date/
    );
  });

  it("rejects out-of-range / NaN coordinates", async () => {
    await expect(computeChart({ ...REF, lat: 999 })).rejects.toThrow(/latitude/);
    await expect(computeChart({ ...REF, lon: 200 })).rejects.toThrow(/longitude/);
    await expect(computeChart({ ...REF, lat: NaN })).rejects.toThrow(/latitude/);
  });

  it("rejects hour 25 / minute 60 when the time is known", async () => {
    await expect(computeChart({ ...REF, hour: 25 })).rejects.toThrow(/hour/);
    await expect(computeChart({ ...REF, minute: 60 })).rejects.toThrow(/minute/);
  });

  it("accepts an unknown time with out-of-range hour/minute (forced to noon)", async () => {
    const chart = await computeChart({ ...REF, timeKnown: false, hour: 25, minute: 99 });
    expect(chart.meta.lagnaUncertain).toBe(true);
    expect(chart.meta.dob).toBe("1985-01-01T12:00");
  });

  it("rejects an unknown ayanamsha", async () => {
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      computeChart({ ...REF, ayanamsha: "BOGUS" as any })
    ).rejects.toThrow(/unknown ayanamsha/);
  });

  it("rejects an empty name", async () => {
    await expect(computeChart({ ...REF, name: "   " })).rejects.toThrow(/name/);
  });

  it("fails explicitly when the ephemeris cannot serve the date (year 9999)", async () => {
    await expect(computeChart({ ...REF, year: 9999 })).rejects.toThrow(
      /ephemeris calculation failed/
    );
  });
});
