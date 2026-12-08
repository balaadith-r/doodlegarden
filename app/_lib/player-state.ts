import "server-only";
import { GRID_COLUMNS, GRID_ROWS } from "../_garden/geometry";
import { INVENTORY_MAX } from "../_inventory/inventory-limit";
import type { LastRoll } from "../_rarity/roll";
import { supabaseAdmin } from "./supabase/server";

/** Which plant (or copy) stands on which tile. */
export type Placement = { plantId: string; tile: { column: number; row: number } };

/** A player's row in player_state (supabase/migrations/0002_plants.sql, 0003_nursery.sql). */
export type StateRow = {
  id: string;
  since_pity: number;
  abysmals: number;
  last_roll: LastRoll | null;
  plant_times: number[];
  donation_times: number[];
  garden: Placement[];
  version: number;
};

const STATE_COLUMNS = "id, since_pity, abysmals, last_roll, plant_times, donation_times, garden, version";

/** The player's state, or a fresh one (version -1: not saved yet). */
export async function readState(id: string): Promise<StateRow> {
  const { data } = await supabaseAdmin().from("player_state").select(STATE_COLUMNS).eq("id", id).maybeSingle<StateRow>();
  if (!data) return { id, since_pity: 0, abysmals: 0, last_roll: null, plant_times: [], donation_times: [], garden: [], version: -1 };
  return { ...data, plant_times: data.plant_times.map(Number), donation_times: data.donation_times.map(Number) };
}

/**
 * Saves the player's state, only if nobody else saved it since it was read
 * (version), so two rolls or donations at once can't both use the same
 * counters or slot.
 */
export async function writeState(state: StateRow, change: Partial<StateRow>): Promise<boolean> {
  const admin = supabaseAdmin();
  if (state.version < 0) {
    const { error } = await admin.from("player_state").insert({ ...state, ...change, version: 0 });
    return !error;
  }
  const { data } = await admin
    .from("player_state")
    .update({ ...change, version: state.version + 1 })
    .eq("id", state.id)
    .eq("version", state.version)
    .select("id")
    .maybeSingle();
  return data !== null;
}

/**
 * Takes back a change writeState just saved, when what it paid for (a plant,
 * a lucky pick, a listing) then failed to save, so the player doesn't lose a
 * daily slot, a pity tick or their pick for nothing (TODO 88). Only if nobody
 * saved the state since: a later roll or donation built on the change, so
 * undoing it then would be wrong.
 */
export async function undoState(state: StateRow, change: Partial<StateRow>): Promise<boolean> {
  // What writeState left: the change, one version on (an insert starts at 0, which is -1 + 1 too).
  const written: StateRow = { ...state, ...change, version: state.version + 1 };
  const before = Object.fromEntries(Object.keys(change).map((key) => [key, state[key as keyof StateRow]])) as Partial<StateRow>;
  return writeState(written, before);
}

function isPlacement(value: unknown): value is Placement {
  if (typeof value !== "object" || value === null) return false;
  const { plantId, tile } = value as Placement;
  if (typeof plantId !== "string" || typeof tile !== "object" || tile === null) return false;
  const { column, row } = tile;
  return Number.isInteger(column) && Number.isInteger(row) && column >= 0 && row >= 0 && column < GRID_COLUMNS && row < GRID_ROWS;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaveGardenResult = { ok: true; garden: Placement[] } | { ok: false };

/**
 * Saves which plant stands on which tile, for a signed-in player (id from the
 * session, never from what was sent). Only the player's own live plants, one
 * per tile. A placement whose plant is gone (deleted, maybe on another device)
 * is dropped rather than failing the whole save (TODO 84); the answer is the
 * garden as saved, so the browser can drop it too. Used by the saveGarden
 * action and by /api/garden (the save sent as the page closes, TODO 85).
 */
export async function storeGarden(id: string, placements: unknown): Promise<SaveGardenResult> {
  if (!Array.isArray(placements) || placements.length > GRID_COLUMNS * GRID_ROWS || !placements.every(isPlacement)) return { ok: false };
  const tiles = new Set(placements.map(({ tile }) => `${tile.column},${tile.row}`));
  if (tiles.size !== placements.length) return { ok: false };
  // Ids that can't be a plant are dropped before asking (the database would refuse the whole question).
  const ids = [...new Set(placements.map((placement) => placement.plantId))].filter((plantId) => UUID.test(plantId));
  const live = new Set<string>();
  if (ids.length > 0) {
    // Originals and Nursery copies can both be planted.
    const [plants, copies] = await Promise.all([
      supabaseAdmin().from("plants").select("id").eq("owner", id).is("deleted_at", null).not("rarity", "is", null).in("id", ids),
      supabaseAdmin().from("copies").select("id").eq("owner", id).is("deleted_at", null).in("id", ids),
    ]);
    // Couldn't check: save nothing, rather than drop plants that may well be there.
    if (plants.error || copies.error) return { ok: false };
    for (const row of [...plants.data, ...copies.data]) live.add(row.id);
  }
  const garden = placements.filter(({ plantId }) => live.has(plantId)).map(({ plantId, tile }) => ({ plantId, tile: { column: tile.column, row: tile.row } }));
  // Only the garden changes, so no version check: it can't clash with a roll.
  const { error } = await supabaseAdmin().from("player_state").upsert({ id, garden }, { onConflict: "id" });
  return error ? { ok: false } : { ok: true, garden };
}

/**
 * Whether the player has room for one more original plant (INVENTORY_MAX:
 * live originals only; Nursery copies don't count). False if it couldn't be
 * counted, so a failed count never lets the cap be passed.
 */
export async function hasRoom(id: string): Promise<boolean> {
  const { count, error } = await supabaseAdmin().from("plants").select("id", { count: "exact", head: true }).eq("owner", id).is("deleted_at", null);
  return !error && count !== null && count < INVENTORY_MAX;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Times still inside the last 24 hours. */
export function lastDay(times: number[], now = Date.now()) {
  return times.filter((time) => now - time < DAY_MS);
}
