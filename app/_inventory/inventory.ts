import { ADMIN_TOOLS } from "../_admin/admin";
import { ANCHOR, BOX, DRAWING_TO_WORLD, FULL_BOX, perchPoints, type Bounds } from "../_drawing/drawing";
import { drawingSvg, upgradeSvgDrawing } from "../_drawing/packed";
import type { PlantArt } from "../_garden/garden-data";
import { putBackInGarden, removeFromGarden } from "../_garden/layout";
import { createPlayerStore, createStoredJson, playerId } from "../_lib/stores";
import type { CopyRow } from "../_nursery/copies";
import { adminSetRarity, deletePlant as deletePlantOnServer, type PlantRow } from "./plant-actions";
import { INVENTORY_MAX } from "./inventory-limit";
import { isRarity, type Rarity } from "../_rarity/rarity";

/**
 * Every plant the player owns. Planting one does not use it up: it stays
 * here, and can stand on any number of tiles.
 *
 * A guest's are kept in this browser's localStorage. A signed-in player's
 * are on the server (plant-actions.ts), loaded once the page knows who's
 * signed in (player-data.ts); this is the copy the page shows.
 */
export type InventoryPlant = {
  id: string;
  name: string;
  /** The drawing's strokes, packed (app/_drawing/packed.ts). The SVG is rebuilt from it to show the plant. */
  drawing: string;
  /** Where the ink is inside the drawing box, so cards can frame it. */
  bounds: Bounds;
  rarity: Rarity;
  /** Rolled with a lucky pick: the three pointers' tiers, in the order they went off (`rarity` is the best). */
  luckyRolls?: Rarity[];
  /** Who drew it: null for the player's own plants, the artist's username for bought ones. */
  artist: string | null;
  /** The artist's signature, packed like the drawing (or an SVG from before packing). */
  signature?: string;
  /** For a copy added from the Nursery: the listing it came from. */
  listingId?: string;
  createdAt: number;
};

export function isBounds(value: unknown): value is Bounds {
  if (typeof value !== "object" || value === null) return false;
  const { x, y, width, height } = value as Bounds;
  return [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0;
}

/** Reads stored plants, filling in fields that older saves did not have. */
function parsePlants(stored: unknown): InventoryPlant[] {
  if (!Array.isArray(stored)) return [];
  const plants: InventoryPlant[] = [];
  for (const entry of stored) {
    if (typeof entry !== "object" || entry === null) continue;
    const { id, name, createdAt, bounds, rarity, luckyRolls, artist, signature, listingId } = entry;
    const drawing = readDrawing(entry);
    if (typeof id !== "string" || typeof name !== "string" || drawing === null) continue;
    plants.push({
      id,
      name,
      drawing,
      bounds: isBounds(bounds) ? bounds : FULL_BOX,
      rarity: isRarity(rarity) ? rarity : "common",
      ...(Array.isArray(luckyRolls) && luckyRolls.length > 0 && luckyRolls.every(isRarity) ? { luckyRolls } : {}),
      artist: typeof artist === "string" ? artist : null,
      ...(typeof signature === "string" ? { signature } : {}),
      ...(typeof listingId === "string" ? { listingId } : {}),
      createdAt: typeof createdAt === "number" ? createdAt : 0,
    });
  }
  return plants;
}

/**
 * A stored plant's drawing: packed strokes, or, for plants saved before
 * packing, their SVG, converted to strokes when that's exact (it is for every
 * drawing this app made). Shared with the Nursery's listings.
 */
export function readDrawing(entry: { drawing?: unknown; svg?: unknown }): string | null {
  if (typeof entry.drawing === "string") return entry.drawing;
  if (typeof entry.svg === "string") return upgradeSvgDrawing(entry.svg);
  return null;
}

export const inventory = createPlayerStore(createStoredJson<InventoryPlant[]>("garden:inventory", [], parsePlants), []);

/**
 * A plant made at Create, waiting for its reveal's SPIN to roll its rarity
 * (TODO 102). It joins the inventory only once rolled, so it's never shown
 * anywhere before then.
 */
export type UnrolledPlant = Pick<InventoryPlant, "id" | "name" | "drawing" | "bounds" | "createdAt">;

const unrolledFields = ({ id, name, drawing, bounds, createdAt }: UnrolledPlant): UnrolledPlant => ({ id, name, drawing, bounds, createdAt });

export const unrolledPlants = createPlayerStore(createStoredJson<UnrolledPlant[]>("garden:unrolled", [], (stored) => parsePlants(stored).map(unrolledFields)), []);

export function unrolledFromRow(row: PlantRow): UnrolledPlant {
  return unrolledFields(plantFromRow(row));
}

/** Takes a plant out of the waiting list once it's rolled (and in the inventory). */
export function forgetUnrolled(plantId: string) {
  unrolledPlants.update((current) => current.filter((plant) => plant.id !== plantId));
}

/** A plant as the server sends it. */
export function plantFromRow(row: PlantRow): InventoryPlant {
  return {
    id: row.id,
    name: row.name,
    drawing: row.drawing,
    bounds: isBounds(row.bounds) ? row.bounds : FULL_BOX,
    rarity: isRarity(row.rarity) ? row.rarity : "common",
    ...(row.lucky_rolls && row.lucky_rolls.every(isRarity) ? { luckyRolls: row.lucky_rolls } : {}),
    artist: null,
    createdAt: Date.parse(row.created_at),
  };
}

/** A Nursery copy as the server sends it, with its artist's current name and signature. Null if its listing is gone. */
export function plantFromCopy(row: CopyRow): InventoryPlant | null {
  const listing = row.listing;
  if (!listing) return null;
  return {
    id: row.id,
    name: listing.name,
    drawing: listing.drawing,
    bounds: isBounds(listing.bounds) ? listing.bounds : FULL_BOX,
    rarity: isRarity(listing.rarity) ? listing.rarity : "common",
    artist: listing.artist?.username ?? "",
    ...(listing.artist ? { signature: listing.artist.signature } : {}),
    listingId: listing.id,
    createdAt: Date.parse(row.created_at),
  };
}

/** Puts a plant the server just made or changed into the player's copy. */
export function upsertPlant(plant: InventoryPlant) {
  inventory.update((current) => (current.some((entry) => entry.id === plant.id) ? current.map((entry) => (entry.id === plant.id ? plant : entry)) : [...current, plant]));
}

export const useInventory = inventory.useValue;
export const readInventory = inventory.get;

export function newId() {
  // randomUUID only exists on secure origins; a phone testing over the LAN
  // (plain http) does not have it.
  return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

export function addPlant(plant: Pick<InventoryPlant, "id" | "name" | "drawing" | "bounds" | "rarity" | "luckyRolls" | "createdAt">): InventoryPlant {
  const created: InventoryPlant = { ...plant, artist: null };
  const before = inventory.get();
  if (!inventory.update((current) => [...current, created])) {
    // A guest's browser couldn't keep it (storage full or blocked): it would
    // be gone after a reload, so it isn't added at all and Create says so (TODO 32).
    inventory.set(before);
    throw new Error("not-saved");
  }
  return created;
}

/**
 * ADMIN ONLY: saves the rarity the wheel just landed on onto the plant being
 * revealed. Does nothing at all unless admin tools are on (development build
 * plus the .env.local flag, see app/_admin/admin.ts), so players can never
 * change a plant's rarity. Rarities are always rolled at SPIN otherwise. A
 * plant not rolled yet joins the inventory with it, skipping the real roll.
 */
export function applyAdminRarity(plant: UnrolledPlant, rarity: Rarity) {
  if (!ADMIN_TOOLS || !isRarity(rarity)) return;
  if (unrolledPlants.get().some((entry) => entry.id === plant.id)) {
    upsertPlant({ ...unrolledFields(plant), rarity, artist: null });
    forgetUnrolled(plant.id);
  } else inventory.update((current) => current.map((entry) => (entry.id === plant.id && entry.rarity !== rarity ? { ...entry, rarity } : entry)));
  if (inventory.isPlayer()) void adminSetRarity(plant.id, rarity);
}

/** Deletes a plant for good, clearing every tile it stands on. */
export function deletePlant(id: string) {
  const plant = inventory.get().find((entry) => entry.id === id);
  if (!plant) return;
  const spots = removeFromGarden(id);
  inventory.update((current) => current.filter((entry) => entry.id !== id));
  // A signed-in player's server deletes it; if it won't, the plant comes back.
  const askedBy = playerId();
  if (!askedBy) return;
  void deletePlantOnServer(id)
    .catch(() => ({ ok: false }))
    .then(({ ok }) => {
      if (ok || playerId() !== askedBy) return;
      // Only this plant and its tiles: whatever else changed meanwhile (a
      // plant made, a copy added, a tile planted) stays (TODO 90).
      inventory.update((current) => (current.some((entry) => entry.id === id) ? current : withPlant(current, plant)));
      putBackInGarden(spots);
    });
}

/** The list with `plant` back in its place: oldest first, as the inventory is kept. */
function withPlant(plants: InventoryPlant[], plant: InventoryPlant) {
  const index = plants.findIndex((entry) => entry.createdAt > plant.createdAt);
  return index === -1 ? [...plants, plant] : [...plants.slice(0, index), plant, ...plants.slice(index)];
}

export function svgDataUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Each drawing is unpacked and turned into an image once, however many cards
// and sprites show it, and however often the saved list is re-read.
const rendered = new Map<string, { url: string; perches: { x: number; y: number }[] }>();
const arts = new WeakMap<InventoryPlant, PlantArt>();
// The most kept: a full inventory plus some Nursery pages. Past it the least recently used go, so browsing the Nursery can't fill the phone's memory.
const RENDERED_MAX = INVENTORY_MAX + 100;

function render(drawing: string) {
  let result = rendered.get(drawing);
  if (result) rendered.delete(drawing);
  else {
    const svg = drawingSvg(drawing);
    result = { url: svgDataUrl(svg), perches: perchPoints(svg).map(({ x, y }) => ({ x: x / BOX.width, y: y / BOX.height })) };
    if (rendered.size >= RENDERED_MAX) rendered.delete(rendered.keys().next().value!);
  }
  // Last in the map = most recently used (a Map keeps insertion order).
  rendered.set(drawing, result);
  return result;
}

/** Works for any stored drawing: inventory plants and Nursery listings alike. */
export function plantImageUrl(plant: { drawing: string }) {
  return render(plant.drawing).url;
}

/** How a drawn plant is shown in the garden. */
export function inventoryArt(plant: InventoryPlant): PlantArt {
  let art = arts.get(plant);
  if (!art) {
    art = {
      alt: plant.name,
      src: plantImageUrl(plant),
      width: BOX.width * DRAWING_TO_WORLD,
      height: BOX.height * DRAWING_TO_WORLD,
      anchor: { x: ANCHOR.x / BOX.width, y: ANCHOR.y / BOX.height },
      ink: {
        x: plant.bounds.x / BOX.width,
        y: plant.bounds.y / BOX.height,
        width: plant.bounds.width / BOX.width,
        height: plant.bounds.height / BOX.height,
      },
      perches: render(plant.drawing).perches,
    };
    arts.set(plant, art);
  }
  return art;
}
