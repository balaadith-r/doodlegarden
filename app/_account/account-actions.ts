"use server";

import { supabaseAdmin, signedInPlayer } from "../_lib/supabase/server";
import { isValidPin, isValidSignature, nameProblem, PIN_SLOTS, RESERVED_NAMES } from "./account-rules";

/**
 * The account's server side. The browser asks; these check who's asking (from
 * the session cookie, never from anything sent) and the rules, then write
 * with the secret key. Players can't write profiles any other way.
 */

/** A profile row as stored. */
export type ProfileRow = {
  id: string;
  username: string;
  signature: string;
  name_changes_left: number;
  pinned: (string | null)[];
  created_at: string;
};

export type ActionResult = { ok: true; profile: ProfileRow } | { ok: false; reason: "signed-out" | "taken" | "invalid" | "no-changes" | "failed" };

const COLUMNS = "id, username, signature, name_changes_left, pinned, created_at";
const UNIQUE_VIOLATION = "23505";

function nameIsFree(name: string) {
  return !RESERVED_NAMES.includes(name.toLowerCase());
}

/** Makes the signed-in player's profile (after Continue with Google). */
export async function createProfile(username: string, signature: string): Promise<ActionResult> {
  const id = await signedInPlayer();
  if (!id) return { ok: false, reason: "signed-out" };
  if (typeof username !== "string" || nameProblem(username) || !isValidSignature(signature)) return { ok: false, reason: "invalid" };
  if (!nameIsFree(username)) return { ok: false, reason: "taken" };
  const { data, error } = await supabaseAdmin().from("profiles").insert({ id, username, signature }).select(COLUMNS).single();
  if (error) return { ok: false, reason: error.code === UNIQUE_VIOLATION && error.message.includes("username") ? "taken" : "failed" };
  return { ok: true, profile: data as ProfileRow };
}

/**
 * Saves the edit pop-up. A new name uses up one of the two changes, only if
 * it's really different (a change of case counts); a signature is free.
 */
export async function updateProfile(change: { username?: string; signature?: string }): Promise<ActionResult> {
  const id = await signedInPlayer();
  if (!id) return { ok: false, reason: "signed-out" };
  const admin = supabaseAdmin();
  const { data: current } = await admin.from("profiles").select(COLUMNS).eq("id", id).single<ProfileRow>();
  if (!current) return { ok: false, reason: "failed" };

  const update: Partial<ProfileRow> = {};
  if (change.signature !== undefined) {
    if (!isValidSignature(change.signature)) return { ok: false, reason: "invalid" };
    update.signature = change.signature;
  }
  const renaming = change.username !== undefined && change.username !== current.username;
  if (renaming) {
    const name = change.username as string;
    if (typeof name !== "string" || nameProblem(name)) return { ok: false, reason: "invalid" };
    if (current.name_changes_left <= 0) return { ok: false, reason: "no-changes" };
    if (!nameIsFree(name)) return { ok: false, reason: "taken" };
    update.username = name;
    update.name_changes_left = current.name_changes_left - 1;
  }
  if (Object.keys(update).length === 0) return { ok: true, profile: current };

  // Only if the count hasn't moved since it was read, so two saves at once
  // can't both spend the same change.
  const { data, error } = await admin.from("profiles").update(update).eq("id", id).eq("name_changes_left", current.name_changes_left).select(COLUMNS).maybeSingle();
  if (error) return { ok: false, reason: error.code === UNIQUE_VIOLATION ? "taken" : "failed" };
  if (!data) return { ok: false, reason: "failed" };
  return { ok: true, profile: data as ProfileRow };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Saves the profile's three pinned slots. Only the player's own live
 * originals can be pinned (TODO 92): anything else (someone else's plant, a
 * copy, a plant deleted since, a second slot with the same plant) is saved as
 * an empty slot, the way the Me page already shows it, rather than refusing
 * the other slots' change.
 */
export async function savePins(pinned: (string | null)[]): Promise<ActionResult> {
  const id = await signedInPlayer();
  if (!id) return { ok: false, reason: "signed-out" };
  if (!Array.isArray(pinned) || pinned.length !== PIN_SLOTS || !pinned.every(isValidPin)) return { ok: false, reason: "invalid" };
  const admin = supabaseAdmin();
  // Ids that can't be a plant aren't asked about (the database would refuse the whole question).
  const ids = [...new Set(pinned.filter((pin): pin is string => pin !== null && UUID.test(pin)))];
  const own = new Set<string>();
  if (ids.length > 0) {
    const { data: plants, error } = await admin.from("plants").select("id").eq("owner", id).is("deleted_at", null).not("rarity", "is", null).in("id", ids);
    if (error) return { ok: false, reason: "failed" };
    for (const plant of plants) own.add(plant.id);
  }
  const kept = pinned.map((pin, slot) => (pin !== null && own.has(pin) && pinned.indexOf(pin) === slot ? pin : null));
  const { data, error } = await admin.from("profiles").update({ pinned: kept }).eq("id", id).select(COLUMNS).single();
  if (error) return { ok: false, reason: "failed" };
  return { ok: true, profile: data as ProfileRow };
}

/** ADMIN ONLY, development only: deletes your profile (not your Google sign-in), to try Fill in some details again. */
export async function adminDeleteProfile(): Promise<{ ok: boolean }> {
  // Same switch as ADMIN_TOOLS (app/_admin/admin.ts): never on a built site.
  if (process.env.NODE_ENV !== "development" || process.env.NEXT_PUBLIC_ADMIN_TOOLS !== "on") return { ok: false };
  const id = await signedInPlayer();
  if (!id) return { ok: false };
  const { error } = await supabaseAdmin().from("profiles").delete().eq("id", id);
  return { ok: !error };
}
