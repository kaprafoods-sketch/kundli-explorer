import { describe, it, expect, beforeEach, vi } from "vitest";

// B1: the Supabase client must be lazy — importing the module with no
// keys must not throw, and every `.from(...)` chain must resolve to a
// `{ data: null, error }` result (code SUPABASE_NOT_CONFIGURED) instead
// of throwing, so existing callers degrade via their normal `error`
// branches (listMyProfiles → [], chart page → notFound(), graha-ai → 404).

async function loadSupabaseUnconfigured() {
  vi.resetModules();
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_KEY;
  return import("@/lib/supabase");
}

async function loadSupabaseConfigured() {
  vi.resetModules();
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_KEY = "test-key-123";
  return import("@/lib/supabase");
}

describe("lib/supabase lazy client (B1)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("importing the module with no keys does not throw", async () => {
    const mod = await loadSupabaseUnconfigured();
    expect(mod.isSupabaseConfigured()).toBe(false);
    expect(mod.getSupabase()).toBeNull();
  });

  it("isSupabaseConfigured() is false when either key is missing", async () => {
    vi.resetModules();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    delete process.env.SUPABASE_SERVICE_KEY;
    const mod = await import("@/lib/supabase");
    expect(mod.isSupabaseConfigured()).toBe(false);
  });

  it("a select/single chain resolves to a not-configured error, not a throw", async () => {
    const { supabase } = await loadSupabaseUnconfigured();
    const { data, error } = await supabase
      .from("Chart")
      .select("*")
      .eq("id", "00000000-0000-0000-0000-000000000000")
      .single();
    expect(data).toBeNull();
    expect(error?.code).toBe("SUPABASE_NOT_CONFIGURED");
  });

  it("every chain shape used in the repo resolves the same way", async () => {
    const { supabase } = await loadSupabaseUnconfigured();

    // listMyProfiles: select + eq + order
    const list = await supabase
      .from("Chart")
      .select("id, name")
      .eq("ownerToken", "tok")
      .order("createdAt", { ascending: false });
    expect(list.error?.code).toBe("SUPABASE_NOT_CONFIGURED");

    // createChart: insert + select + single
    const created = await supabase
      .from("Chart")
      .insert({ name: "x" })
      .select("id")
      .single();
    expect(created.error?.code).toBe("SUPABASE_NOT_CONFIGURED");

    // feedback: select + eq + order + limit, update + eq, delete + eq
    const sel = await supabase
      .from("TutorMessage")
      .select("id, role")
      .eq("chartId", "c")
      .eq("role", "assistant")
      .order("createdAt", { ascending: false })
      .limit(1);
    expect(sel.error?.code).toBe("SUPABASE_NOT_CONFIGURED");

    const upd = await supabase
      .from("TutorMessage")
      .update({ rating: "true" })
      .eq("id", "m");
    expect(upd.error?.code).toBe("SUPABASE_NOT_CONFIGURED");

    const del = await supabase.from("Chart").delete().eq("id", "c");
    expect(del.error?.code).toBe("SUPABASE_NOT_CONFIGURED");

    // chart page: abortSignal chain (M3) must also resolve, not throw
    const aborted = await supabase
      .from("Chart")
      .select("*")
      .eq("id", "c")
      .abortSignal(AbortSignal.timeout(1000))
      .single();
    expect(aborted.error?.code).toBe("SUPABASE_NOT_CONFIGURED");
  });

  it(".then(({ error }) => …) style works (graha-ai persist path)", async () => {
    const { supabase } = await loadSupabaseUnconfigured();
    let captured: unknown;
    await supabase
      .from("TutorMessage")
      .insert({ chartId: "c", role: "user", content: "hi" })
      .then(({ error }) => {
        captured = error;
      });
    expect((captured as { code: string }).code).toBe("SUPABASE_NOT_CONFIGURED");
  });

  it("non-`from` property access throws a clear error when unconfigured", async () => {
    const { supabase } = await loadSupabaseUnconfigured();
    expect(
      () => (supabase as unknown as { auth: unknown }).auth,
    ).toThrow(/not configured/i);
  });

  it("with keys present, getSupabase() returns a real client (no network call)", async () => {
    const mod = await loadSupabaseConfigured();
    expect(mod.isSupabaseConfigured()).toBe(true);
    expect(mod.getSupabase()).not.toBeNull();
    expect(typeof mod.supabase.from).toBe("function");
  });
});
