import { saveGarden } from "../_inventory/plant-actions";
import { createMemoryValue, createPlayerStore, createStoredJson } from "../_lib/stores";
import { GRID_COLUMNS, GRID_ROWS, sameTile, type GardenTile } from "./geometry";

/**
 * Which inventory plant stands on which tile. Planting never takes a plant out
 * of the inventory, and the same plant can stand on any number of tiles.
 *
 * A guest's is kept in this browser; a signed-in player's on the server
 * (saved a moment after the last change, so moving several plants is one save).
 */
export type Placement = { plantId: string; tile: GardenTile };

export function isTile(value: unknown): value is GardenTile {
  if (typeof value !== "object" || value === null) return false;
  const { column, row } = value as GardenTile;
  return Number.isInteger(column) && Number.isInteger(row) && column >= 0 && row >= 0 && column < GRID_COLUMNS && row < GRID_ROWS;
}

export function parsePlacements(stored: unknown): Placement[] {
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (entry): entry is Placement => typeof entry === "object" && entry !== null && typeof entry.plantId === "string" && isTile(entry.tile),
  );
}

export const layout = createPlayerStore(createStoredJson<Placement[]>("garden:layout", [], parsePlacements), []);

const SAVE_DELAY_MS = 800;
let saveTimer: number | undefined;
/** Counts changes, so an answer to an older save never undoes a newer change. */
let edits = 0;
let failedSaves = 0;

function canSave() {
  // Never before it has loaded: the save replaces the whole garden, so saving
  // the empty stand-in would wipe it (TODO 83).
  return layout.isPlayer() && layout.isLoaded();
}

/** A signed-in player's garden is saved on the server shortly after it changes. */
function changed() {
  edits += 1;
  if (!canSave()) return;
  failedSaves = 0;
  scheduleSave(SAVE_DELAY_MS);
}

function scheduleSave(delay: number) {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void save(), delay);
}

async function save() {
  if (!canSave()) return;
  const sent = layout.get();
  const editsSent = edits;
  const result = await saveGarden(sent).catch(() => null);
  // Changed again meanwhile: that change has its own save on the way.
  if (editsSent !== edits || !canSave()) return;
  if (result?.ok) {
    failedSaves = 0;
    // The server dropped plants that are gone (deleted elsewhere): drop them here too (TODO 84).
    if (result.garden.length !== sent.length) layout.set(result.garden);
    return;
  }
  // Not saved (offline, say): keep this garden and try again, 5 s, 10 s… up to a minute apart.
  failedSaves += 1;
  scheduleSave(Math.min(5000 * 2 ** (failedSaves - 1), 60_000));
}

export const usePlacements = layout.useValue;

export function placementAt(placements: Placement[], tile: GardenTile) {
  return placements.find((placement) => sameTile(placement.tile, tile)) ?? null;
}

/** Puts a plant on a tile, in place of whatever stood there. */
export function plantOnTile(plantId: string, tile: GardenTile) {
  layout.update((current) => [...current.filter((placement) => !sameTile(placement.tile, tile)), { plantId, tile }]);
  changed();
}

/** Clears this tile. The plant itself stays in the inventory. */
export function stashTile(tile: GardenTile) {
  layout.update((current) => current.filter((placement) => !sameTile(placement.tile, tile)));
  changed();
}

/** Takes a plant off every tile it stands on. */
export function removeFromGarden(plantId: string) {
  // A signed-in player's server takes it off too, when the plant is deleted.
  // Counted as a change, so an answer to a save sent before can't put it back.
  edits += 1;
  layout.update((current) => current.filter((placement) => placement.plantId !== plantId));
}

/**
 * The plant chosen with "Use" on the inventory page, waiting for the player to
 * tap a tile in the garden. Not saved, and dropped if they leave the garden
 * without planting it.
 */
export const pendingPlant = createMemoryValue<string | null>(null);
