import { useMemo } from "react";
import { FULL_BOX, type Bounds } from "../_drawing/drawing";
import { addCopiedPlant, isBounds, newId, readDrawing, readInventory, useInventory, type InventoryPlant } from "../_inventory/inventory";
import { limitLeft, spendLimit } from "../_lib/daily-limits";
import { createMemoryValue, createStoredJson } from "../_lib/stores";
import { isRarity, rarityRank, type Rarity } from "../_rarity/rarity";
import type { ConfettiPiece } from "../_lib/confetti";

/**
 * The Nursery: plants players have donated, which anyone can add a copy of to
 * their own inventory. Donating keeps the plant in your inventory; adding
 * never uses a listing up, but each player can only add a plant once.
 *
 * TEMPORARY: kept in this browser's localStorage until there is a backend
 * (TODO 16). Everything the pages use goes through this file and is shaped
 * like a server's answers: they ask for one page of results at a time
 * (useNurseryPage), and donating or adding is an async request that can
 * fail. Swapping in Supabase later should only change this file.
 */
export type NurseryListing = {
  id: string;
  name: string;
  /** The drawing's strokes, packed (app/_drawing/packed.ts). */
  drawing: string;
  bounds: Bounds;
  rarity: Rarity;
  /** Who drew it: null for the player's own donations, the artist's username otherwise. */
  artist: string | null;
  signature?: string;
  /** For the player's own donations: the inventory plant it was donated from. */
  sourcePlantId?: string;
  donatedAt: number;
};

function parseListings(stored: unknown): NurseryListing[] {
  if (!Array.isArray(stored)) return [];
  const listings: NurseryListing[] = [];
  for (const entry of stored) {
    if (typeof entry !== "object" || entry === null) continue;
    const { id, name, bounds, rarity, artist, signature, sourcePlantId, donatedAt } = entry;
    const drawing = readDrawing(entry);
    if (typeof id !== "string" || typeof name !== "string" || drawing === null) continue;
    listings.push({
      id,
      name,
      drawing,
      bounds: isBounds(bounds) ? bounds : FULL_BOX,
      rarity: isRarity(rarity) ? rarity : "common",
      artist: typeof artist === "string" ? artist : null,
      ...(typeof signature === "string" ? { signature } : {}),
      ...(typeof sourcePlantId === "string" ? { sourcePlantId } : {}),
      donatedAt: typeof donatedAt === "number" ? donatedAt : 0,
    });
  }
  return listings;
}

const nursery = createStoredJson<NurseryListing[]>("garden:nursery", [], parseListings);

// How long the pretend server takes to answer, so the pages already cope with
// waiting (a busy button) the way they will with a real one.
const PRETEND_SERVER_MS = 350;

function pretendServer() {
  return new Promise((resolve) => window.setTimeout(resolve, PRETEND_SERVER_MS));
}

export type NurserySort = "latest" | "oldest" | "rarity";
/** All listings, only the player's own donations, or only plants they don't have yet. */
export type NurseryShow = "all" | "mine" | "unowned";

export type NurseryQuery = { search: string; sort: NurserySort; show: NurseryShow; page: number; perPage: number };

export type NurseryCard = NurseryListing & { owned: boolean };

export type NurseryPage = {
  cards: NurseryCard[];
  /** How many listings match, over all pages. */
  total: number;
  /** The page actually returned (an out-of-range page comes back as the last). */
  page: number;
  pageCount: number;
  /** The Nursery has no listings at all, whatever the search and filter. */
  isEmpty: boolean;
};

function compare(sort: NurserySort) {
  const newestFirst = (a: NurseryListing, b: NurseryListing) => b.donatedAt - a.donatedAt;
  switch (sort) {
    case "latest":
      return newestFirst;
    case "oldest":
      return (a: NurseryListing, b: NurseryListing) => a.donatedAt - b.donatedAt;
    case "rarity":
      return (a: NurseryListing, b: NurseryListing) => rarityRank(b.rarity) - rarityRank(a.rarity) || newestFirst(a, b);
  }
}

/**
 * One page of the Nursery for a search, sort and filter. With a backend this
 * becomes a request for that page (searching names and artists on the server,
 * with an index), so only the cards on screen are ever downloaded.
 */
export function useNurseryPage(query: NurseryQuery): NurseryPage {
  const listings = nursery.useValue();
  const plants = useInventory();

  return useMemo(() => {
    const owned = new Set(plants.flatMap((plant) => (plant.listingId ? [plant.listingId] : [])));
    const search = query.search.trim().toLowerCase();
    const matches = listings
      .filter((listing) => {
        if (query.show === "mine" && listing.artist !== null) return false;
        if (query.show === "unowned" && (listing.artist === null || owned.has(listing.id))) return false;
        if (!search) return true;
        return listing.name.toLowerCase().includes(search) || (listing.artist ?? "").toLowerCase().includes(search);
      })
      .sort(compare(query.sort));

    const pageCount = Math.max(1, Math.ceil(matches.length / query.perPage));
    const page = Math.min(Math.max(query.page, 0), pageCount - 1);
    const cards = matches
      .slice(page * query.perPage, (page + 1) * query.perPage)
      .map((listing) => ({ ...listing, owned: listing.artist === null || owned.has(listing.id) }));
    return { cards, total: matches.length, page, pageCount, isEmpty: listings.length === 0 };
  }, [listings, plants, query.search, query.sort, query.show, query.page, query.perPage]);
}

/** Inventory plants the player has already donated (each can only be donated once). */
export function useDonatedPlantIds() {
  const listings = nursery.useValue();
  return useMemo(() => new Set(listings.flatMap((listing) => (listing.sourcePlantId ? [listing.sourcePlantId] : []))), [listings]);
}

/** Donating failed because today's donations (DAILY_LIMITS) are used up. */
export class DonationLimitError extends Error {
  constructor() {
    super("No donations left today.");
  }
}

/** Puts one of the player's own drawings in the Nursery. They keep the plant. */
export async function donatePlant(plant: InventoryPlant): Promise<NurseryListing> {
  await pretendServer();
  if (plant.artist !== null) throw new Error("Only your own drawings can be donated.");
  const existing = nursery.get().find((listing) => listing.sourcePlantId === plant.id);
  if (existing) return existing;
  // A few donations a day (DAILY_LIMITS), so farmed plants can't flood the Nursery.
  if (limitLeft("donations").left <= 0) throw new DonationLimitError();
  spendLimit("donations");
  const listing: NurseryListing = {
    id: newId(),
    name: plant.name,
    drawing: plant.drawing,
    bounds: plant.bounds,
    rarity: plant.rarity,
    artist: null,
    ...(plant.signature ? { signature: plant.signature } : {}),
    sourcePlantId: plant.id,
    donatedAt: Date.now(),
  };
  nursery.update((current) => [...current, listing]);
  return listing;
}

/** Adds a copy of another artist's listing to the player's inventory. */
export async function addFromNursery(listing: NurseryListing): Promise<InventoryPlant> {
  await pretendServer();
  if (listing.artist === null) throw new Error("This is your own plant.");
  const existing = readInventory().find((plant) => plant.listingId === listing.id);
  if (existing) return existing;
  return addCopiedPlant({
    name: listing.name,
    drawing: listing.drawing,
    bounds: listing.bounds,
    rarity: listing.rarity,
    signature: listing.signature,
    artist: listing.artist,
    listingId: listing.id,
  });
}

/**
 * The pop-up shown over the Nursery after adding or donating a plant (or when
 * that failed). Set just before showing the Nursery; cleared by its Okay.
 */
export type NurseryNotice = {
  id: number;
  /** limit: today's donations are used up (no plant named). */
  kind: "added" | "donated" | "failed" | "limit";
  name: string;
  /** Made when the notice is, so it bursts as the pop-up appears; null with reduced motion. */
  confetti: ConfettiPiece[] | null;
};

export const nurseryNotice = createMemoryValue<NurseryNotice | null>(null);

/** ADMIN ONLY (see app/_admin/admin.ts): the whole Nursery, for test listings. */
export const adminNursery = nursery;
