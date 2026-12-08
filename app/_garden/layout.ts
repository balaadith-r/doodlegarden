import { saveGarden } from "../_inventory/plant-actions";
import { createMemoryValue, createPlayerStore, createStoredJson, dataOwner } from "../_lib/stores";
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
/** Set while a save is waiting to be sent (after a change, or to try again). */
let saveTimer: number | undefined;
/** Counts changes, so an answer to an older save never undoes a newer change. */
let edits = 0;
let failedSaves = 0;

type SaveResult = Awaited<ReturnType<typeof saveGarden>>;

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

/**
 * Sends a waiting save now, instead of when its timer is up (TODO 85). Used
 * when the page is hidden or closed, where the timer may never run, and
 * before signing out, after which the save would be refused.
 */
export async function saveGardenNow(leaving = false) {
  if (saveTimer === undefined) return;
  window.clearTimeout(saveTimer);
  await save(leaving);
}

/**
 * When leaving, the save goes with `keepalive`, so it is still sent after the
 * tab closes or the phone locks; a server action's request could be cut off.
 * The garden is noted in this browser too, for a page that loads before
 * that save is done (a reload, say).
 */
function send(placements: Placement[], leaving: boolean): Promise<SaveResult> {
  if (!leaving) return saveGarden(placements);
  noteLeaving(placements);
  return fetch("/api/garden", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(placements) })
    .then((response) => response.json() as Promise<SaveResult>);
}

/** Saves on their way, and whether two were at once (so they may land in either order). */
let sending = 0;
let overlapped = false;

async function save(leaving = false) {
  saveTimer = undefined;
  if (!canSave()) return;
  const sent = layout.get();
  const editsSent = edits;
  // A save sent as the page closes goes at once (waiting, it might never go), even past one still on its way.
  overlapped = sending > 0;
  sending += 1;
  const result = await send(sent, leaving).catch(() => null);
  sending -= 1;
  if (!canSave()) return;
  if (result?.ok) {
    failedSaves = 0;
    // The older one may have landed last and overwritten the newer: send the latest once more.
    if (overlapped && sending === 0) {
      overlapped = false;
      scheduleSave(0);
      return;
    }
    if (sending === 0) forgetLeaving();
    // The server dropped plants that are gone (deleted elsewhere): drop them here too (TODO 84).
    // Not if it changed again meanwhile: that change has its own save on the way.
    if (editsSent === edits && result.garden.length !== sent.length) layout.set(result.garden);
    return;
  }
  // A newer save is already waiting, and carries this garden too.
  if (saveTimer !== undefined) return;
  // Not saved (offline, say): keep this garden and try again, 5 s, 10 s… up to a minute apart.
  failedSaves += 1;
  scheduleSave(Math.min(5000 * 2 ** (failedSaves - 1), 60_000));
}

/**
 * The garden a page sent as it closed, kept for a minute. The save may still
 * be on its way when the next page asks the server (a reload is quicker), and
 * that page would show the garden from before, then save over the change with
 * its next one.
 */
const LEAVING_KEY = "garden:leaving";
const LEAVING_KEPT_MS = 60_000;

function noteLeaving(garden: Placement[]) {
  const owner = dataOwner.get();
  if (typeof owner !== "object") return;
  try {
    localStorage.setItem(LEAVING_KEY, JSON.stringify({ id: owner.id, garden, at: Date.now() }));
  } catch {
    // Storage full or blocked: the save itself still goes.
  }
}

function forgetLeaving() {
  try {
    localStorage.removeItem(LEAVING_KEY);
  } catch {}
}

function leavingGarden(id: string): Placement[] | null {
  try {
    const note = JSON.parse(localStorage.getItem(LEAVING_KEY) ?? "null");
    if (note?.id !== id || typeof note.at !== "number" || Date.now() - note.at > LEAVING_KEPT_MS) return null;
    return parsePlacements(note.garden);
  } catch {
    return null;
  }
}

/**
 * Shows a signed-in player's garden once their data has loaded
 * (player-data.ts): the one saved on the server, or the one a page sent as it
 * closed a moment ago, which is saved again in case it hadn't landed (TODO 85).
 * Only plants they still have: a placement left behind by a plant deleted
 * elsewhere would never show, and the next save drops it on the server too (TODO 84).
 */
export function showPlayerGarden(id: string, saved: Placement[], owns: (plantId: string) => boolean) {
  const leaving = leavingGarden(id);
  layout.setPlayer(id, (leaving ?? saved).filter((placement) => owns(placement.plantId)));
  if (leaving) changed();
  else forgetLeaving();
}

if (typeof window !== "undefined") {
  // Hidden covers switching apps, locking the phone and most tab closes; pagehide the rest.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void saveGardenNow(true);
  });
  window.addEventListener("pagehide", () => void saveGardenNow(true));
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

/**
 * Takes a plant off every tile it stands on (it's being deleted), and gives
 * back the spots it stood on. A signed-in player's garden is saved as after
 * any change: that save is what clears it on the server too (TODO 91).
 */
export function removeFromGarden(plantId: string): Placement[] {
  const removed = layout.get().filter((placement) => placement.plantId === plantId);
  if (removed.length === 0) return [];
  layout.update((current) => current.filter((placement) => placement.plantId !== plantId));
  changed();
  return removed;
}

/**
 * Puts a plant back where it stood (its delete was refused), on the tiles
 * that are still empty: anything planted there since stays (TODO 90).
 */
export function putBackInGarden(spots: Placement[]) {
  const current = layout.get();
  const back = spots.filter((spot) => !placementAt(current, spot.tile));
  if (back.length === 0) return;
  layout.set([...current, ...back]);
  changed();
}

/**
 * The plant chosen with "Use" on the inventory page, waiting for the player to
 * tap a tile in the garden. Not saved, and dropped if they leave the garden
 * without planting it.
 */
export const pendingPlant = createMemoryValue<string | null>(null);
