import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";

// Feedback route (B1 + m4 + X2): with no Supabase keys the route must
// 503 with a generic message instead of crashing at import time or
// hanging; validation 400s fire before any database touch. The module
// is re-imported fresh per test so it reads the (deleted) env vars.

async function loadRouteUnconfigured() {
  vi.resetModules();
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_KEY;
  return import("@/app/api/graha-ai/feedback/route");
}

function postReq(body: unknown) {
  return new NextRequest("http://localhost/api/graha-ai/feedback", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

describe("POST /api/graha-ai/feedback with no Supabase keys", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("returns 503 with a generic message for a valid body (B1)", async () => {
    const { POST } = await loadRouteUnconfigured();
    const res = await POST(postReq({ chartId: "c1", rating: "true" }));
    expect(res.status).toBe(503);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Feedback is temporarily unavailable");
    // m4: no raw Supabase error text leaks into the response.
    expect(json.error).not.toMatch(/supabase|SUPABASE|PGRST/i);
  });

  it("returns 400 for invalid JSON before touching the database", async () => {
    const { POST } = await loadRouteUnconfigured();
    const res = await POST(postReq("{not json"));
    expect(res.status).toBe(400);
  });

  it("returns 400 for a missing chartId", async () => {
    const { POST } = await loadRouteUnconfigured();
    const res = await POST(postReq({ rating: "true" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for a non-string chartId (X2)", async () => {
    const { POST } = await loadRouteUnconfigured();
    const res = await POST(postReq({ chartId: 42, rating: "true" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for a non-boolean useful (X2)", async () => {
    const { POST } = await loadRouteUnconfigured();
    const res = await POST(postReq({ chartId: "c1", useful: "yes" }));
    expect(res.status).toBe(400);
  });
});
