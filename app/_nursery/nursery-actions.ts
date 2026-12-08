"use server";

import { inkBounds } from "../_drawing/drawing";
import { unpackStrokes } from "../_drawing/packed";
import { isValidSignature } from "../_account/account-rules";
import { lastDay, readState, undoState, writeState } from "../_lib/player-state";
import { supabaseAdmin, signedInPlayer } from "../_lib/supabase/server";
import { COPY_COLUMNS, type CopyRow } from "./copies";
import { isRarity, type Rarity } from "../_rarity/rarity";

/**
 * The Nursery's server side: donating and adding copies. Browsing doesn't
 * come here: the browser reads pages straight from the database
 * (nursery_page, supabase/migrations/0003_nursery.sql), so it costs no
 * server function. The rules (TODO 14):
 * - Only your own originals can be donated, each once. You keep the plant.
 * - 5 donations in any 24 hours (DAILY_LIMITS in daily-limits.ts).
 * - Adding never uses a listing up; one copy of each per player, never your own.
 */
const DONATIONS_PER_DAY = 5;

export type DonateResult = { ok: true; listingId: string; donationTimes: number[] } | { ok: false; reason: "signed-out" | "no-profile" | "invalid" | "limit" | "busy" | "failed" };

/** Puts one of the player's own drawings in the Nursery. They keep the plant. */
export async function donatePlant(plantId: string): Promise<DonateResult> {
  const id = await signedInPlayer();
  if (!id) return { ok: false, reason: "signed-out" };
  const admin = supabaseAdmin();
  const [{ data: profile }, { data: plant }] = await Promise.all([
    admin.from("profiles").select("id").eq("id", id).maybeSingle(),
    admin.from("plants").select("id, name, drawing, bounds, rarity").eq("id", plantId).eq("owner", id).is("deleted_at", null).not("rarity", "is", null).maybeSingle(),
  ]);
  // Listings show their artist's name and signature, so donating needs a profile.
  if (!profile) return { ok: false, reason: "no-profile" };
  if (!plant) return { ok: false, reason: "invalid" };

  // Already donated: nothing more to do (and no donation used up).
  const { data: existing } = await admin.from("listings").select("id").eq("plant_id", plantId).maybeSingle();
  const state = await readState(id);
  if (existing) return { ok: true, listingId: existing.id, donationTimes: lastDay(state.donation_times) };

  const now = Date.now();
  const times = lastDay(state.donation_times, now);
  if (times.length >= DONATIONS_PER_DAY) return { ok: false, reason: "limit" };
  const donationTimes = [...times, now];
  const change = { donation_times: donationTimes };
  if (!(await writeState(state, change))) return { ok: false, reason: "busy" };

  const { data: listing, error } = await admin
    .from("listings")
    .insert({ plant_id: plant.id, artist: id, name: plant.name, drawing: plant.drawing, bounds: plant.bounds, rarity: plant.rarity })
    .select("id")
    .single();
  if (error || !listing) {
    // Not donated: the day's donation goes back (TODO 88).
    await undoState(state, change);
    return { ok: false, reason: "failed" };
  }
  return { ok: true, listingId: listing.id, donationTimes };
}

export type AddResult = { ok: true; copy: CopyRow } | { ok: false; reason: "signed-out" | "own" | "invalid" | "failed" };

/** Adds a copy of another artist's listing to the player's inventory (once each). */
export async function addCopy(listingId: string): Promise<AddResult> {
  const id = await signedInPlayer();
  if (!id) return { ok: false, reason: "signed-out" };
  const admin = supabaseAdmin();
  const { data: listing } = await admin.from("listings").select("id, artist").eq("id", listingId).maybeSingle();
  if (!listing) return { ok: false, reason: "invalid" };
  if (listing.artist === id) return { ok: false, reason: "own" };
  // A copy deleted earlier comes back; otherwise a new one (or the one they have).
  const { data: copy, error } = await admin
    .from("copies")
    .upsert({ owner: id, listing_id: listingId, deleted_at: null }, { onConflict: "owner,listing_id" })
    .select(COPY_COLUMNS)
    .single<CopyRow>();
  if (error || !copy) return { ok: false, reason: "failed" };
  return { ok: true, copy };
}

// ADMIN ONLY, development only (same switch as ADMIN_TOOLS in app/_admin/admin.ts:
// never on a built site). Test artists share the live database, so clear them
// before going live.
function adminOn() {
  return process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_ADMIN_TOOLS === "on";
}

export type TestListing = { name: string; drawing: string; rarity: Rarity; artist: string; signature: string; minutesAgo: number };

/** ADMIN: listings "donated by" made-up artists (accounts nobody can sign in to), for testing the Nursery. */
export async function adminAddTestListings(listings: TestListing[]): Promise<{ ok: boolean }> {
  if (!adminOn() || !(await signedInPlayer()) || !Array.isArray(listings) || listings.length > 30) return { ok: false };
  const admin = supabaseAdmin();
  const artists = new Map<string, string>();
  for (const listing of listings) {
    const strokes = unpackStrokes(listing.drawing);
    if (!strokes || !isRarity(listing.rarity) || !isValidSignature(listing.signature)) continue;
    let artistId = artists.get(listing.artist);
    if (!artistId) {
      const { data: found } = await admin.from("profiles").select("id").eq("username_key", listing.artist.toLowerCase()).eq("test", true).maybeSingle();
      artistId = found?.id;
      if (!artistId) {
        const { data: user, error } = await admin.auth.admin.createUser({ email: `test-${crypto.randomUUID()}@doodlegarden.test`, email_confirm: true });
        if (error || !user.user) return { ok: false };
        artistId = user.user.id;
        const { error: profileError } = await admin.from("profiles").insert({ id: artistId, username: listing.artist, signature: listing.signature, test: true });
        if (profileError) {
          await admin.auth.admin.deleteUser(artistId);
          continue;
        }
      }
      artists.set(listing.artist, artistId);
    }
    await admin.from("listings").insert({
      artist: artistId,
      name: listing.name.slice(0, 20),
      drawing: listing.drawing,
      bounds: inkBounds(strokes),
      rarity: listing.rarity,
      donated_at: new Date(Date.now() - listing.minutesAgo * 60_000).toISOString(),
    });
  }
  return { ok: true };
}

/** ADMIN: deletes every test artist, with their listings (and everyone's copies of them). */
export async function adminClearTestListings(): Promise<{ ok: boolean }> {
  if (!adminOn() || !(await signedInPlayer())) return { ok: false };
  const admin = supabaseAdmin();
  const { data } = await admin.from("profiles").select("id").eq("test", true);
  for (const { id } of data ?? []) await admin.auth.admin.deleteUser(id);
  return { ok: true };
}
