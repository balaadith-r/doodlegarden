import { layout, parsePlacements } from "../_garden/layout";
import { inventory, plantFromRow } from "../_inventory/inventory";
import type { PlantRow } from "../_inventory/plant-actions";
import { luck, parseLuck } from "../_rarity/luck";
import { limitLog } from "./daily-limits";
import { dataOwner } from "./stores";
import { supabaseBrowser } from "./supabase/browser";

/**
 * Loads a signed-in player's game from the server into the page: plants,
 * luck, today's plants (for the limit) and the garden. Read straight from the
 * database, which only lets players read their own rows; every change goes
 * through the server actions instead (plant-actions.ts).
 */
export async function loadPlayerData(id: string) {
  const supabase = supabaseBrowser();
  const [plants, state] = await Promise.all([
    supabase.from("plants").select("id, name, drawing, bounds, rarity, lucky_rolls, created_at").eq("owner", id).is("deleted_at", null).order("created_at"),
    supabase.from("player_state").select("since_pity, abysmals, last_roll, plant_times, garden").eq("id", id).maybeSingle(),
  ]);
  // Signed out, or someone else signed in, while it loaded.
  const owner = dataOwner.get();
  if (typeof owner !== "object" || owner.id !== id) return;
  inventory.setPlayer(id, ((plants.data ?? []) as PlantRow[]).map(plantFromRow));
  const row = state.data;
  luck.setPlayer(id, parseLuck(row ? { sincePity: row.since_pity, abysmals: row.abysmals, lastRoll: row.last_roll ?? undefined } : {}));
  limitLog.setPlayer(id, { plants: Array.isArray(row?.plant_times) ? row.plant_times.map(Number) : [], donations: [] });
  layout.setPlayer(id, parsePlacements(row?.garden ?? []));
}
