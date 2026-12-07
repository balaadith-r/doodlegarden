import { layout, parsePlacements } from "../_garden/layout";
import { inventory, plantFromCopy, plantFromRow, type InventoryPlant } from "../_inventory/inventory";
import type { PlantRow } from "../_inventory/plant-actions";
import { COPY_COLUMNS, type CopyRow } from "../_nursery/copies";
import { donatedPlants } from "../_nursery/nursery";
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
  const [plants, copies, state, donated] = await Promise.all([
    supabase.from("plants").select("id, name, drawing, bounds, rarity, lucky_rolls, created_at").eq("owner", id).is("deleted_at", null).order("created_at"),
    supabase.from("copies").select(COPY_COLUMNS).eq("owner", id).is("deleted_at", null).order("created_at"),
    supabase.from("player_state").select("since_pity, abysmals, last_roll, plant_times, donation_times, garden").eq("id", id).maybeSingle(),
    supabase.from("listings").select("plant_id").eq("artist", id).not("plant_id", "is", null),
  ]);
  // Signed out, or someone else signed in, while it loaded.
  const owner = dataOwner.get();
  if (typeof owner !== "object" || owner.id !== id) return;
  // Originals and Nursery copies together, oldest first, as the inventory lists them.
  const originals = ((plants.data ?? []) as PlantRow[]).map(plantFromRow);
  const copied = ((copies.data ?? []) as unknown as CopyRow[]).map(plantFromCopy).filter((plant): plant is InventoryPlant => plant !== null);
  inventory.setPlayer(id, [...originals, ...copied].sort((a, b) => a.createdAt - b.createdAt));
  donatedPlants.setPlayer(id, (donated.data ?? []).map((row) => row.plant_id as string));
  const row = state.data;
  luck.setPlayer(id, parseLuck(row ? { sincePity: row.since_pity, abysmals: row.abysmals, lastRoll: row.last_roll ?? undefined } : {}));
  const times = (value: unknown) => (Array.isArray(value) ? value.map(Number) : []);
  limitLog.setPlayer(id, { plants: times(row?.plant_times), donations: times(row?.donation_times) });
  layout.setPlayer(id, parsePlacements(row?.garden ?? []));
}
