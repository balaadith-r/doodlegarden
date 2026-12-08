import type { Bounds } from "../_drawing/drawing";
import { addPlant, forgetUnrolled, inventory, newId, plantFromRow, unrolledFromRow, unrolledPlants, upsertPlant, type InventoryPlant, type UnrolledPlant } from "../_inventory/inventory";
import { INVENTORY_MAX } from "../_inventory/inventory-limit";
import { createPlant as createPlantOnServer, rollPlant as rollPlantOnServer, type PlantResult, type PlayerLuck } from "../_inventory/plant-actions";
import { limitLeft, limitLog, spendLimit } from "../_lib/daily-limits";
import { playerId } from "../_lib/stores";
import { luck } from "./luck";
import { RARITIES, type Rarity } from "./rarity";
import { luckyRollFor, ODDS, rollFor, type RarityOdds } from "./roll";

export { ODDS, pickTier, type RarityOdds } from "./roll";

/** A new plant's drawing, as Create hands it over. */
export type NewPlant = {
  name: string;
  /** The drawing's strokes, packed (app/_drawing/packed.ts). */
  drawing: string;
  /** Where the ink is inside the drawing box (the server works it out again for itself). */
  bounds: Bounds;
};

/** What a roll decided. */
export type RarityRollResult = {
  rarity: Rarity;
  /** A lucky pick: the three pointers' tiers, in the order they go off. `rarity` is the best of them. */
  luckyRolls?: Rarity[];
  /** Pity stepped in: this roll was guaranteed Legendary or better. */
  pity?: boolean;
};

/**
 * The one place plants and their rarity come from. Pure luck: the drawing
 * never changes the odds (roll.ts has the roll, pity and lucky picks).
 *
 * Create only makes the plant; it's rolled at its reveal's SPIN, with or
 * without a lucky pick, chosen first (TODO 102). Until then it waits in
 * unrolledPlants, and joins the inventory once rolled.
 *
 * - A signed-in player's plant is made and rolled on the server
 *   (plant-actions.ts), from counters only the server can change, so nobody
 *   can choose their own rarity.
 * - A guest's is rolled here in their browser. That's fine: a guest's plants
 *   never leave this browser or carry over to an account (TODO 75).
 */
export const rarityEngine = {
  odds: ODDS as RarityOdds,

  /** Makes a plant from a drawing (Create): saves it, not rolled yet, and counts it for the daily limit. */
  async create(input: NewPlant): Promise<UnrolledPlant> {
    // Not before the account and its plants are known: until then nothing can
    // be stored, and the plant would be handed back without being kept (TODO 86).
    if (!inventory.isLoaded()) throw new Error("loading");
    // At the cap of originals, no more (the server refuses too, for players).
    const originals = inventory.get().filter((plant) => plant.artist === null).length + unrolledPlants.get().length;
    if (originals >= INVENTORY_MAX) throw new Error("full");
    const id = playerId();
    if (id) {
      const result = await createPlantOnServer({ name: input.name, drawing: input.drawing });
      if (playerId() !== id) throw new Error("signed-out");
      if (!result.ok) throw new Error(result.reason);
      applyPlayerLuck(result.luck);
      const plant = unrolledFromRow(result.plant);
      unrolledPlants.update((current) => [...current, plant]);
      return plant;
    }
    if (limitLeft("plants").left <= 0) throw new Error("limit");
    const plant: UnrolledPlant = { id: newId(), name: input.name, drawing: input.drawing, bounds: input.bounds, createdAt: Date.now() };
    // The plant first: if this browser can't keep it, it throws and nothing
    // is spent, so Create says "Couldn't save" and the drawing stays (TODO 32).
    const before = unrolledPlants.get();
    if (!unrolledPlants.update((current) => [...current, plant])) {
      unrolledPlants.set(before);
      throw new Error("not-saved");
    }
    spendLimit("plants");
    return plant;
  },

  /**
   * Rolls a plant made at Create (its reveal's SPIN), with a lucky pick if
   * `usePick`: three rolls, and the plant keeps the best.
   */
  async roll(plantId: string, usePick: boolean): Promise<RarityRollResult> {
    const id = playerId();
    if (id) {
      const plant = applied(id, await rollPlantOnServer(plantId, usePick));
      return { rarity: plant.rarity, luckyRolls: plant.luckyRolls };
    }
    const waiting = unrolledPlants.get().find((plant) => plant.id === plantId);
    if (!waiting) throw new Error("invalid");
    // Only the counters: the whole luck would carry the last roll along inside this one (TODO 89).
    const { sincePity, abysmals } = luck.get();
    const outcome = usePick ? luckyRollFor(plantId, { sincePity, abysmals }) : rollFor(plantId, { sincePity, abysmals });
    if (!outcome) throw new Error("no-pick");
    // The plant first: if this browser can't keep it, it throws and nothing is spent.
    addPlant({ ...waiting, rarity: outcome.rarity, ...(outcome.luckyRolls ? { luckyRolls: outcome.luckyRolls } : {}) });
    forgetUnrolled(plantId);
    luck.set({ ...outcome.counters, lastRoll: outcome.lastRoll });
    return { rarity: outcome.rarity, luckyRolls: outcome.luckyRolls, ...(outcome.pity ? { pity: true } : {}) };
  },
};

/** A signed-in player's luck and limit, as the server just sent them. */
export function applyPlayerLuck({ plantTimes, donationTimes, ...counters }: PlayerLuck) {
  luck.set(counters);
  limitLog.set({ plants: plantTimes, donations: donationTimes });
}

/**
 * Takes in the server's answer to a roll: the plant, now rolled, and the luck after
 * it. Only if the player who asked is still the one signed in: otherwise it
 * would land in the guest's (or another player's) game (TODO 86). Theirs is
 * saved on the server, and shows when they sign back in.
 */
function applied(askedBy: string, result: PlantResult): InventoryPlant {
  if (playerId() !== askedBy) throw new Error("signed-out");
  if (!result.ok) throw new Error(result.reason);
  applyPlayerLuck(result.luck);
  const plant = plantFromRow(result.plant);
  upsertPlant(plant);
  forgetUnrolled(plant.id);
  return plant;
}

function oddsTotal(odds: RarityOdds) {
  return RARITIES.reduce((total, rarity) => total + Math.max(0, odds[rarity]), 0);
}

/** Each tier's chance as a fraction of 1, lowest tier first. */
export function rarityShares(odds: RarityOdds): { rarity: Rarity; share: number }[] {
  const total = oddsTotal(odds);
  return RARITIES.map((rarity) => ({ rarity, share: total > 0 ? Math.max(0, odds[rarity]) / total : 0 }));
}

/** A share as a percentage for people: "45%", "0.5%". */
export function formatShare(share: number) {
  return `${Number((share * 100).toFixed(2))}%`;
}
