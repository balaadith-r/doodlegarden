import "server-only";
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

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Times still inside the last 24 hours. */
export function lastDay(times: number[], now = Date.now()) {
  return times.filter((time) => now - time < DAY_MS);
}
