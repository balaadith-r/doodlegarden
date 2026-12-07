"use server";

import { inkBounds, isBigEnough, type Bounds } from "../_drawing/drawing";
import { unpackStrokes } from "../_drawing/packed";
import { hasRoom, lastDay, readState, storeGarden, undoState, writeState, type Placement, type SaveGardenResult } from "../_lib/player-state";
import { supabaseAdmin, signedInPlayer } from "../_lib/supabase/server";
import { isRarity, type Rarity } from "../_rarity/rarity";
import { luckyPickFor, parseCounters, rollFor, type Counters, type LastRoll } from "../_rarity/roll";

/**
 * A signed-in player's plants, luck, daily limit and garden, on the server.
 * Who's asking comes from the session cookie, never from anything sent. The
 * roll happens here, from counters only the server can change, so nobody can
 * choose a rarity; drawings are checked, and their framing worked out here.
 * Guests never come here: their game stays in their browser and never
 * carries over (TODO 75).
 */

/** Same limits as the browser (daily-limits.ts, plant-creator.tsx). */
const PLANTS_PER_DAY = 25;
const NAME_MAX = 20;
/** A packed drawing longer than this isn't a real drawing (the database checks it too). */
const DRAWING_MAX = 200_000;

export type PlantRow = {
  id: string;
  name: string;
  drawing: string;
  bounds: Bounds;
  rarity: Rarity;
  lucky_rolls: Rarity[] | null;
  created_at: string;
};

/** What the browser shows of the player's luck and limits, after each change. */
export type PlayerLuck = Counters & { lastRoll?: LastRoll; plantTimes: number[]; donationTimes: number[] };

export type PlantResult = { ok: true; plant: PlantRow; luck: PlayerLuck } | { ok: false; reason: "signed-out" | "invalid" | "limit" | "full" | "no-pick" | "busy" | "failed" };

const PLANT_COLUMNS = "id, name, drawing, bounds, rarity, lucky_rolls, created_at";

function luckOf(counters: Counters, lastRoll: LastRoll | null, plantTimes: number[], donationTimes: number[]): PlayerLuck {
  return { ...counters, ...(lastRoll ? { lastRoll } : {}), plantTimes, donationTimes };
}

/** Makes a plant: checks the drawing and the daily limit, rolls its rarity, saves both. */
export async function createPlant(input: { name: string; drawing: string }): Promise<PlantResult> {
  const id = await signedInPlayer();
  if (!id) return { ok: false, reason: "signed-out" };
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  const drawing = input?.drawing;
  if (!name || name.length > NAME_MAX || typeof drawing !== "string" || drawing.length > DRAWING_MAX) return { ok: false, reason: "invalid" };
  const strokes = unpackStrokes(drawing);
  if (!strokes || !isBigEnough(strokes)) return { ok: false, reason: "invalid" };

  const state = await readState(id);
  const now = Date.now();
  const plantTimes = lastDay(state.plant_times, now);
  if (plantTimes.length >= PLANTS_PER_DAY) return { ok: false, reason: "limit" };
  if (!(await hasRoom(id))) return { ok: false, reason: "full" };

  const plantId = crypto.randomUUID();
  const outcome = rollFor(plantId, { sincePity: state.since_pity, abysmals: state.abysmals });
  const times = [...plantTimes, now];
  const change = { since_pity: outcome.counters.sincePity, abysmals: outcome.counters.abysmals, last_roll: outcome.lastRoll, plant_times: times };
  if (!(await writeState(state, change))) return { ok: false, reason: "busy" };

  const { data, error } = await supabaseAdmin()
    .from("plants")
    .insert({ id: plantId, owner: id, name, drawing, bounds: inkBounds(strokes), rarity: outcome.rarity })
    .select(PLANT_COLUMNS)
    .single<PlantRow>();
  if (error || !data) {
    // No plant: the slot and the roll go back (TODO 88).
    await undoState(state, change);
    return { ok: false, reason: "failed" };
  }
  return { ok: true, plant: data, luck: luckOf(outcome.counters, outcome.lastRoll, times, state.donation_times) };
}

/** Spends a lucky pick on the plant just created (before its reveal): best of three. */
export async function spendLuckyPick(plantId: string): Promise<PlantResult> {
  const id = await signedInPlayer();
  if (!id) return { ok: false, reason: "signed-out" };
  const state = await readState(id);
  const outcome = luckyPickFor(plantId, state.last_roll ?? undefined);
  if (!outcome) return { ok: false, reason: "no-pick" };
  const change = { since_pity: outcome.counters.sincePity, abysmals: outcome.counters.abysmals, last_roll: outcome.lastRoll };
  if (!(await writeState(state, change))) return { ok: false, reason: "busy" };
  const { data, error } = await supabaseAdmin()
    .from("plants")
    .update({ rarity: outcome.rarity, lucky_rolls: outcome.luckyRolls })
    .eq("id", plantId)
    .eq("owner", id)
    .select(PLANT_COLUMNS)
    .single<PlantRow>();
  if (error || !data) {
    // The plant kept its rarity: the pick isn't used up (TODO 88).
    await undoState(state, change);
    return { ok: false, reason: "failed" };
  }
  return { ok: true, plant: data, luck: luckOf(outcome.counters, outcome.lastRoll, state.plant_times, state.donation_times) };
}

/**
 * Deletes a plant for good (from the player's view: the row is kept, marked
 * deleted, so its daily-limit slot isn't given back and copies can still
 * point to it later).
 *
 * The garden isn't touched here: the browser takes the plant off its tiles
 * and saves the garden (saveGarden), the one place the garden is written, so
 * a delete and a save can't overwrite each other (TODO 91). A spot left
 * behind (that save never sent) shows nowhere: loading, saving and public
 * gardens all skip plants that are gone (TODO 84).
 */
export async function deletePlant(plantId: string): Promise<{ ok: boolean }> {
  const id = await signedInPlayer();
  if (!id || typeof plantId !== "string") return { ok: false };
  const admin = supabaseAdmin();
  const deletedAt = new Date().toISOString();
  // An original, or else a copy from the Nursery (same ids space: both uuids).
  const { data: plant, error } = await admin.from("plants").update({ deleted_at: deletedAt }).eq("id", plantId).eq("owner", id).is("deleted_at", null).select("id");
  if (error) return { ok: false };
  if (plant.length === 0) {
    const { error: copyError } = await admin.from("copies").update({ deleted_at: deletedAt }).eq("id", plantId).eq("owner", id).is("deleted_at", null);
    if (copyError) return { ok: false };
  }
  return { ok: true };
}

/** Saves which plant stands on which tile (the rules are in storeGarden). */
export async function saveGarden(placements: Placement[]): Promise<SaveGardenResult> {
  const id = await signedInPlayer();
  if (!id) return { ok: false };
  return storeGarden(id, placements);
}

// ADMIN ONLY, development only (same switch as ADMIN_TOOLS in app/_admin/admin.ts:
// never on a built site). For testing luck and the reveal on a real account.
function adminOn() {
  return process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_ADMIN_TOOLS === "on";
}

/** ADMIN: saves the tier the wheel landed on (after an admin re-roll) onto the plant. */
export async function adminSetRarity(plantId: string, rarity: Rarity): Promise<{ ok: boolean }> {
  const id = await signedInPlayer();
  if (!adminOn() || !id || !isRarity(rarity)) return { ok: false };
  const { error } = await supabaseAdmin().from("plants").update({ rarity }).eq("id", plantId).eq("owner", id);
  return { ok: !error };
}

/** ADMIN: sets the luck counters, or forgets today's plants and donations (resetLimit). */
export async function adminSetLuck(change: { counters?: Counters; resetLimit?: boolean }): Promise<PlayerLuck | null> {
  const id = await signedInPlayer();
  if (!adminOn() || !id) return null;
  const state = await readState(id);
  const counters = change.counters ? parseCounters(change.counters) : { sincePity: state.since_pity, abysmals: state.abysmals };
  const plantTimes = change.resetLimit ? [] : state.plant_times;
  const donationTimes = change.resetLimit ? [] : state.donation_times;
  const saved = await writeState(state, { since_pity: counters.sincePity, abysmals: counters.abysmals, plant_times: plantTimes, donation_times: donationTimes });
  return saved ? luckOf(counters, state.last_roll, plantTimes, donationTimes) : null;
}
