import { useEffect, useMemo, useState } from "react";
import { FULL_BOX, type Bounds } from "../_drawing/drawing";
import { isBounds, plantFromCopy, upsertPlant, type InventoryPlant } from "../_inventory/inventory";
import { limitLog } from "../_lib/daily-limits";
import { createMemoryValue, createPlayerStore, createStoredJson, dataOwner, playerId } from "../_lib/stores";
import { supabaseBrowser } from "../_lib/supabase/browser";
import { isRarity, type Rarity } from "../_rarity/rarity";
import { addCopy, donatePlant as donateOnServer } from "./nursery-actions";
import type { ConfettiPiece } from "../_lib/confetti";

/**
 * The Nursery: plants players have donated, which anyone can add a copy of to
 * their own inventory. Donating keeps the plant in your inventory; adding
 * never uses a listing up, but each player can only add a plant once.
 *
 * On the server (TODO 16, stage 3). Anyone, guests too (TODO 76), can browse:
 * pages come straight from the database (nursery_page), one page at a time,
 * searched there. Donating and adding need an account and go through the
 * server's rules (nursery-actions.ts).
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
  /** The artist's current signature, packed. */
  signature?: string;
  /** For the player's own donations: the inventory plant it was donated from. */
  sourcePlantId?: string;
  donatedAt: number;
};

export type NurserySort = "latest" | "oldest" | "rarity";
/** All listings, only the player's own donations, or only plants they don't have yet. */
export type NurseryShow = "all" | "mine" | "unowned";

export type NurseryQuery = {
  search: string;
  sort: NurserySort;
  show: NurseryShow;
  page: number;
  perPage: number;
};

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
  /** False until the first page has arrived. */
  loaded: boolean;
};

const NOT_LOADED: NurseryPage = {
  cards: [],
  total: 0,
  page: 0,
  pageCount: 1,
  isEmpty: false,
  loaded: false,
};

/** Goes up after donating or adding, so the page on screen is fetched again. */
const nurseryVersion = createMemoryValue(0);

function bump() {
  nurseryVersion.set(nurseryVersion.get() + 1);
}

function parseCard(entry: Record<string, unknown>): NurseryCard | null {
  const { id, name, drawing, bounds, rarity, artist, signature, sourcePlantId, donatedAt, owned } = entry;
  if (typeof id !== "string" || typeof name !== "string" || typeof drawing !== "string") return null;
  return {
    id,
    name,
    drawing,
    bounds: isBounds(bounds) ? bounds : FULL_BOX,
    rarity: isRarity(rarity) ? rarity : "common",
    artist: typeof artist === "string" ? artist : null,
    ...(typeof signature === "string" ? { signature } : {}),
    ...(typeof sourcePlantId === "string" ? { sourcePlantId } : {}),
    donatedAt: Number(donatedAt) || 0,
    owned: owned === true,
  };
}

/**
 * One page of the Nursery for a search, sort and filter, asked of the
 * database (searching names and artists there), so only the cards on screen
 * are ever downloaded. Keeps showing the last page while the next one loads.
 */
export function useNurseryPage(query: NurseryQuery): NurseryPage {
  const version = nurseryVersion.useValue();
  const owner = dataOwner.useValue();
  const ownerKey = typeof owner === "object" ? owner.id : owner;
  // Each page belongs to whoever asked: signing in or out never shows the
  // other one's greyed (owned) cards, even if the next page fails to load.
  const [result, setResult] = useState<{
    owner: string;
    page: NurseryPage;
  } | null>(null);

  useEffect(() => {
    // Who's asking decides "mine" and "owned", so wait until that's known.
    if (ownerKey === "loading") return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabaseBrowser().rpc("nursery_page", {
        search: query.search.trim(),
        sort: query.sort,
        show: query.show,
        page_index: query.page,
        per_page: query.perPage,
      });
      if (cancelled || error || typeof data !== "object" || data === null) return;
      const page = data as Record<string, unknown>;
      const cards = (Array.isArray(page.cards) ? page.cards : []).map((card) => parseCard(card as Record<string, unknown>)).filter((card): card is NurseryCard => card !== null);
      setResult({
        owner: ownerKey,
        page: {
          cards,
          total: Number(page.total) || 0,
          page: Number(page.page) || 0,
          pageCount: Math.max(1, Number(page.pageCount) || 1),
          isEmpty: page.isEmpty === true,
          loaded: true,
        },
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [query.search, query.sort, query.show, query.page, query.perPage, version, ownerKey]);

  return result?.owner === ownerKey ? result.page : NOT_LOADED;
}

/** A signed-in player's originals that are already in the Nursery (each can only be donated once). */
export const donatedPlants = createPlayerStore(
  createStoredJson<string[]>("nursery:donated", [], (stored) => (Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [])),
  [],
);

/** Inventory plants the player has already donated. */
export function useDonatedPlantIds() {
  const ids = donatedPlants.useValue();
  return useMemo(() => new Set(ids), [ids]);
}

/** Donating failed because today's donations (DAILY_LIMITS) are used up. */
export class DonationLimitError extends Error {
  constructor() {
    super("No donations left today.");
  }
}

/** Puts one of the player's own drawings in the Nursery. They keep the plant. Needs an account. */
export async function donatePlant(plant: InventoryPlant): Promise<void> {
  const id = playerId();
  if (!id || plant.artist !== null) throw new Error("Only your own drawings can be donated, signed in.");
  await supabaseBrowser().auth.getSession();
  const result = await donateOnServer(plant.id);
  // Signed out (or in as someone else) meanwhile: not theirs to store (TODO 86).
  if (playerId() !== id) throw new Error("signed-out");
  if (!result.ok) throw result.reason === "limit" ? new DonationLimitError() : new Error(result.reason);
  donatedPlants.update((current) => (current.includes(plant.id) ? current : [...current, plant.id]));
  limitLog.update((current) => ({
    ...current,
    donations: result.donationTimes,
  }));
  bump();
}

/** Adds a copy of another artist's listing to the player's inventory. Needs an account. */
export async function addFromNursery(listing: NurseryListing): Promise<InventoryPlant> {
  const id = playerId();
  if (!id || listing.artist === null) throw new Error("Can't add this plant.");
  await supabaseBrowser().auth.getSession();
  const result = await addCopy(listing.id);
  if (playerId() !== id) throw new Error("signed-out");
  if (!result.ok) throw new Error(result.reason);
  const plant = plantFromCopy(result.copy);
  if (!plant) throw new Error("failed");
  upsertPlant(plant);
  bump();
  return plant;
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

/** ADMIN ONLY: refreshes the page on screen after test listings change. */
export const adminRefreshNursery = bump;
