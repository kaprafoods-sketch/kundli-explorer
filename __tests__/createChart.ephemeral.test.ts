/**
 * Key-free chart creation (keys-at-the-end rule, 2026-12-06).
 *
 * When Supabase is not configured, `createChartAction` must still run the
 * wizard → chart flow: compute with the pure engine, keep the chart in the
 * in-memory ephemeral store, and redirect to `/chart/eph_<id>` — without
 * ever importing the Supabase client (its module-scope `createClient`
 * throws when the keys are absent, B1). When Supabase IS configured the
 * action persists as before, and any insert failure surfaces only the
 * generic user-safe message (m4).
 *
 * The heavy deps are mocked; the ephemeral store and the persistence
 * check are real.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => {
  const fakeChart = {
    meta: {
      name: "Aarav Sharma",
      dob: "1990-05-15T08:30",
      tobUTC: "1990-05-15T03:00:00.000Z",
      lat: 28.6139,
      lon: 77.209,
      tz: "Asia/Kolkata",
      ayanamsha: "LAHIRI",
      lagnaUncertain: false,
      ayanamshaValue: 23.8,
    },
    lagnaSign: 9,
    ascendant: { lon: 257, sign: "sagittarius", degInSign: 17 },
    placements: [],
    navamsha: [],
    dasha: {
      order: [],
      years: {},
      timeline: [],
      current: {
        maha: { lord: "sun", start: "", end: "" },
        antar: { lord: "sun", start: "", end: "" },
        antars: [],
      },
    },
  };
  return {
    fakeChart,
    computeChart: vi.fn(async () => fakeChart),
    redirect: vi.fn((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    cookiesSet: vi.fn(),
    from: vi.fn(),
    insertPayload: null as unknown,
    insertResult: {
      data: { id: "11111111-2222-3333-4444-555555555555" },
      error: null,
    } as { data: { id: string } | null; error: { message: string } | null },
  };
});

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: mocks.cookiesSet }),
  headers: async () => new Headers(),
}));
vi.mock("@/lib/rateLimit", () => ({
  checkRateLimit: () => ({ allowed: true, retryAfter: 0 }),
  rateLimitKey: () => "test-key",
  ipFromHeaders: () => "127.0.0.1",
  CREATE_CHART_RATE_LIMIT: { prefix: "create-chart", limit: 5, windowMs: 600_000 },
}));
vi.mock("@/lib/astro/computeChart", () => ({ computeChart: mocks.computeChart }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (...args: unknown[]) => {
      mocks.from(...args);
      return {
        insert: (payload: unknown) => {
          mocks.insertPayload = payload;
          return {
            select: () => ({ single: async () => mocks.insertResult }),
          };
        },
      };
    },
  },
}));

import { createChartAction } from "@/app/actions/createChart";
import {
  getEphemeralChart,
  saveEphemeralChart,
  isChartPersistenceConfigured,
  EPHEMERAL_ID_PREFIX,
} from "@/lib/ephemeralCharts";
import {
  setAnalyticsSink,
  resetAnalyticsSink,
  type AnalyticsEventName,
  type AnalyticsProps,
} from "@/lib/analytics";

// Analytics (Phase 0): onboarding_completed must fire after a successful
// persist AND on the key-free ephemeral path, and never on a failed save.
let capturedEvents: [AnalyticsEventName, AnalyticsProps][] = [];

function validForm(): FormData {
  const fd = new FormData();
  fd.set("name", "Aarav Sharma");
  fd.set("date", "1990-05-15");
  fd.set("time", "08:30");
  fd.set("timeKnown", "true");
  fd.set("lat", "28.6139");
  fd.set("lon", "77.209");
  fd.set("interests", "career,health");
  fd.set("depth", "deep");
  fd.set("intentNote", "A quick career check.");
  return fd;
}

/** The action always ends in a redirect (thrown); return the target URL. */
async function redirectTarget(fd: FormData): Promise<string> {
  try {
    await createChartAction(fd);
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.startsWith("NEXT_REDIRECT:")) return msg.slice("NEXT_REDIRECT:".length);
    throw e;
  }
  throw new Error("createChartAction did not redirect");
}

const OLD_URL = process.env.SUPABASE_URL;
const OLD_KEY = process.env.SUPABASE_SERVICE_KEY;

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_KEY;
  mocks.insertPayload = null;
  mocks.insertResult = {
    data: { id: "11111111-2222-3333-4444-555555555555" },
    error: null,
  };
  capturedEvents = [];
  setAnalyticsSink({
    track: (event, props) => {
      capturedEvents.push([event, props]);
    },
  });
});

afterEach(() => {
  resetAnalyticsSink();
  if (OLD_URL !== undefined) process.env.SUPABASE_URL = OLD_URL;
  else delete process.env.SUPABASE_URL;
  if (OLD_KEY !== undefined) process.env.SUPABASE_SERVICE_KEY = OLD_KEY;
  else delete process.env.SUPABASE_SERVICE_KEY;
});

describe("createChartAction — key-free (ephemeral) path", () => {
  it("reports persistence as unconfigured when the env vars are absent", () => {
    expect(isChartPersistenceConfigured()).toBe(false);
  });

  it("computes the chart and redirects to an ephemeral /chart/eph_ URL without touching Supabase", async () => {
    const url = await redirectTarget(validForm());
    expect(url).toMatch(/^\/chart\/eph_/);
    expect(mocks.computeChart).toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();

    const id = url.split("/chart/")[1]!;
    const row = getEphemeralChart(id);
    expect(row).not.toBeNull();
    expect(row!.name).toBe("Aarav Sharma");
    expect(row!.dob).toBe("1990-05-15T08:30");
    expect(row!.data).toBe(mocks.fakeChart);
    expect(row!.interests).toEqual(["career", "health"]);
    expect(capturedEvents).toEqual([["onboarding_completed", {}]]);
  });
});

describe("createChartAction — persisted path", () => {
  it("inserts and redirects to the persisted id when Supabase is configured", async () => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_KEY = "test-service-key";
    expect(isChartPersistenceConfigured()).toBe(true);

    const url = await redirectTarget(validForm());
    expect(url).toBe("/chart/11111111-2222-3333-4444-555555555555");
    expect(mocks.from).toHaveBeenCalledWith("Chart");
    const payload = mocks.insertPayload as Record<string, unknown>;
    expect(payload.name).toBe("Aarav Sharma");
    expect(payload.dob).toBe("1990-05-15T08:30");
    expect(getEphemeralChart("eph_does-not-exist")).toBeNull();
    expect(capturedEvents).toEqual([["onboarding_completed", {}]]);
  });

  it("maps an insert error to the generic user-safe message (m4)", async () => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_KEY = "test-service-key";
    mocks.insertResult = {
      data: null,
      error: { message: 'relation "Chart" does not exist' },
    };

    let message = "";
    try {
      await createChartAction(validForm());
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toBe("We couldn't save your chart. Please try again in a moment.");
    expect(message).not.toMatch(/relation|does not exist/);
    expect(capturedEvents).toEqual([]);
  });
});

describe("ephemeral store", () => {
  it("round-trips a row and returns null for unknown ids", () => {
    const id = saveEphemeralChart({
      name: "Test",
      dob: "1990-05-15T08:30",
      lat: 28.6,
      lon: 77.2,
      tz: "Asia/Kolkata",
      ayanamsha: "LAHIRI",
      data: mocks.fakeChart as never,
      ownerToken: "owner-1",
      interests: [],
      depth: "deep",
      intentNote: null,
    });
    expect(id.startsWith(EPHEMERAL_ID_PREFIX)).toBe(true);
    expect(getEphemeralChart(id)?.name).toBe("Test");
    expect(getEphemeralChart("eph_nope")).toBeNull();
  });

  it("issues unique ids", () => {
    const base = {
      name: "Test",
      dob: "1990-05-15T08:30",
      lat: 28.6,
      lon: 77.2,
      tz: "Asia/Kolkata",
      ayanamsha: "LAHIRI",
      data: mocks.fakeChart as never,
      ownerToken: "owner-1",
      interests: [],
      depth: "deep",
      intentNote: null,
    };
    const a = saveEphemeralChart({ ...base });
    const b = saveEphemeralChart({ ...base });
    expect(a).not.toBe(b);
  });
});
