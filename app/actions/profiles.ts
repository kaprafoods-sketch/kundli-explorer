"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import {
  supabase,
  isSupabaseConfigured,
  abortSignalAfter,
  SUPABASE_QUERY_TIMEOUT_MS,
} from "@/lib/supabase";
import type { ChartRow } from "@/lib/types";

const COOKIE = "kx_owner";

async function getToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(COOKIE)?.value ?? null;
}

export async function listMyProfiles(): Promise<ChartRow[]> {
  const token = await getToken();
  if (!token) return [];

  // Same stall class as M3: bound the query so a stalled database can't
  // hang the home page or the chart page. Any failure → empty list.
  const { signal, cancel } = abortSignalAfter(SUPABASE_QUERY_TIMEOUT_MS);
  try {
    const { data, error } = await supabase
      .from("Chart")
      .select("id, name, dob, lat, lon, tz, ayanamsha, data, createdAt, ownerToken, relation, interests, depth, intentNote")
      .eq("ownerToken", token)
      .order("createdAt", { ascending: false })
      .abortSignal(signal);

    if (error) return [];
    return (data ?? []) as ChartRow[];
  } catch {
    return [];
  } finally {
    cancel();
  }
}

// Owner lookup for rename/delete. Returns the stored owner token, null
// when the row is missing / not owned (no existence oracle — the caller
// answers "Not authorized" for both), or "unavailable" when the lookup
// itself stalled.
async function loadOwnerToken(id: string): Promise<string | null | "unavailable"> {
  const { signal, cancel } = abortSignalAfter(SUPABASE_QUERY_TIMEOUT_MS);
  try {
    const { data: row, error } = await supabase
      .from("Chart")
      .select("ownerToken")
      .eq("id", id)
      .abortSignal(signal)
      .single();
    if (error || !row) return null;
    return (row as { ownerToken: string | null }).ownerToken;
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return "unavailable";
    return null;
  } finally {
    cancel();
  }
}

function requireConfigured(): void {
  // Keys absent: there is no database to rename/delete in — say so
  // plainly instead of the misleading "Not authorized" the no-row path
  // would otherwise give.
  if (!isSupabaseConfigured()) {
    throw new Error("Profiles are unavailable — the database is not configured.");
  }
}

async function requireOwner(id: string, token: string): Promise<void> {
  const ownerToken = await loadOwnerToken(id);
  if (ownerToken === "unavailable") {
    throw new Error("Profiles are temporarily unavailable. Please try again.");
  }
  if (ownerToken === null || ownerToken !== token) throw new Error("Not authorized");
}

export async function renameProfile(id: string, name: string, relation: string) {
  const token = await getToken();
  if (!token) throw new Error("No session");
  requireConfigured();
  await requireOwner(id, token);

  const { signal, cancel } = abortSignalAfter(SUPABASE_QUERY_TIMEOUT_MS);
  let updateError: unknown = null;
  try {
    const res = await supabase
      .from("Chart")
      .update({ name: name.trim(), relation: relation.trim() || null })
      .eq("id", id)
      .abortSignal(signal);
    updateError = res.error;
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new Error("Profiles are temporarily unavailable. Please try again.");
    }
    console.error("[profiles] rename failed:", e);
    throw new Error("Couldn't save your changes. Please try again.");
  } finally {
    cancel();
  }
  if (updateError) {
    console.error("[profiles] rename failed:", updateError);
    throw new Error("Couldn't save your changes. Please try again.");
  }
  revalidatePath("/");
}

export async function deleteProfile(id: string) {
  const token = await getToken();
  if (!token) throw new Error("No session");
  requireConfigured();
  await requireOwner(id, token);

  const { signal, cancel } = abortSignalAfter(SUPABASE_QUERY_TIMEOUT_MS);
  let deleteError: unknown = null;
  try {
    const res = await supabase
      .from("Chart")
      .delete()
      .eq("id", id)
      .abortSignal(signal);
    deleteError = res.error;
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new Error("Profiles are temporarily unavailable. Please try again.");
    }
    console.error("[profiles] delete failed:", e);
    throw new Error("Couldn't delete this profile. Please try again.");
  } finally {
    cancel();
  }
  if (deleteError) {
    console.error("[profiles] delete failed:", deleteError);
    throw new Error("Couldn't delete this profile. Please try again.");
  }
  revalidatePath("/");
}
