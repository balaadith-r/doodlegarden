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
 *
 * All or nothing: if any part can't be read, nothing is shown as theirs and
 * it tries again (TODO 83). Until it has loaded, their copies stay unloaded
 * and can't be changed (stores.ts), so the garden is never saved from an
 * empty stand-in, which would wipe the real one.
 */
export async function loadPlayerData(id: string) {
  const run = ++latestLoad;
  // Still the latest load, and still this player signed in (not signed out,
  // or someone else signed in, while it loaded).
  const wanted = () => {
    const owner = dataOwner.get();
    return run === latestLoad && typeof owner === "object" && owner.id === id;
  };
  for (let attempt = 0; ; attempt++) {
    const data = await fetchPlayerData(id).catch(() => null);
    if (!wanted()) return;
    if (data) {
      show(id, data);
      return;
    }
    await waitToRetry(attempt);
    if (!wanted()) return;
  }
}

/** Counts loads, so only the latest one shows its answer or keeps trying. */
let latestLoad = 0;

/** Everything the page shows of a player's game, or null if any of it couldn't be read. */
async function fetchPlayerData(id: string) {
  const supabase = supabaseBrowser();
  const [plants, copies, state, donated] = await Promise.all([
    supabase.from("plants").select("id, name, drawing, bounds, rarity, lucky_rolls, created_at").eq("owner", id).is("deleted_at", null).order("created_at"),
    supabase.from("copies").select(COPY_COLUMNS).eq("owner", id).is("deleted_at", null).order("created_at"),
    supabase.from("player_state").select("since_pity, abysmals, last_roll, plant_times, donation_times, garden").eq("id", id).maybeSingle(),
    supabase.from("listings").select("plant_id").eq("artist", id).not("plant_id", "is", null),
  ]);
  if (plants.error || copies.error || state.error || donated.error) return null;
  // No player_state row (data null, no error) is a new player: nothing saved yet.
  return { plants: plants.data, copies: copies.data, state: state.data, donated: donated.data };
}

type PlayerData = NonNullable<Awaited<ReturnType<typeof fetchPlayerData>>>;

function show(id: string, { plants, copies, state: row, donated }: PlayerData) {
  // Originals and Nursery copies together, oldest first, as the inventory lists them.
  const originals = (plants as PlantRow[]).map(plantFromRow);
  const copied = (copies as unknown as CopyRow[]).map(plantFromCopy).filter((plant): plant is InventoryPlant => plant !== null);
  const owned = [...originals, ...copied].sort((a, b) => a.createdAt - b.createdAt);
  inventory.setPlayer(id, owned);
  donatedPlants.setPlayer(id, donated.map((listing) => listing.plant_id as string));
  luck.setPlayer(id, parseLuck(row ? { sincePity: row.since_pity, abysmals: row.abysmals, lastRoll: row.last_roll ?? undefined } : {}));
  const times = (value: unknown) => (Array.isArray(value) ? value.map(Number) : []);
  limitLog.setPlayer(id, { plants: times(row?.plant_times), donations: times(row?.donation_times) });
  // Only plants they still have: a placement left behind by a plant deleted
  // elsewhere would never show, and the next save drops it on the server too (TODO 84).
  const ids = new Set(owned.map((plant) => plant.id));
  layout.setPlayer(id, parsePlacements(row?.garden ?? []).filter((placement) => ids.has(placement.plantId)));
}

/** Waits before trying again: 1 s, then 2, 4, 8… up to 30 s, or until the browser is back online. */
function waitToRetry(attempt: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = window.setTimeout(done, Math.min(1000 * 2 ** attempt, 30_000));
    window.addEventListener("online", done);
  });
}
