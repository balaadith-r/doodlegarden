import type { Bounds } from "../_drawing/drawing";
import { addPlant, inventory, newId, plantFromRow, setRolledRarity, upsertPlant, type InventoryPlant } from "../_inventory/inventory";
import { createPlant as createPlantOnServer, spendLuckyPick as spendLuckyPickOnServer, type PlantResult, type PlayerLuck } from "../_inventory/plant-actions";
import { limitLeft, limitLog, spendLimit } from "../_lib/daily-limits";
import { luck } from "./luck";
import { RARITIES, type Rarity } from "./rarity";
import { luckyPickFor, ODDS, rollFor, type RarityOdds } from "./roll";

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
 * - A signed-in player's plant is made and rolled on the server
 *   (plant-actions.ts), from counters only the server can change, so nobody
 *   can choose their own rarity.
 * - A guest's is rolled here in their browser. That's fine: a guest's plants
 *   never leave this browser or carry over to an account (TODO 75).
 */
export const rarityEngine = {
  odds: ODDS as RarityOdds,

  /** Makes a plant from a drawing (Create): rolls it, saves it, counts it for the daily limit. */
  async create(input: NewPlant): Promise<InventoryPlant> {
    if (inventory.isPlayer()) return applied(await createPlantOnServer({ name: input.name, drawing: input.drawing }));
    if (limitLeft("plants").left <= 0) throw new Error("limit");
    const id = newId();
    const outcome = rollFor(id, luck.get());
    luck.set({ ...outcome.counters, lastRoll: outcome.lastRoll });
    spendLimit("plants");
    return addPlant({ id, ...input, rarity: outcome.rarity });
  },

  /**
   * Spends a lucky pick on the plant just created (before its reveal): its
   * roll becomes the first of three, and the plant keeps the best.
   */
  async spendLuckyPick(plantId: string): Promise<RarityRollResult> {
    if (inventory.isPlayer()) {
      const plant = applied(await spendLuckyPickOnServer(plantId));
      return { rarity: plant.rarity, luckyRolls: plant.luckyRolls };
    }
    const outcome = luckyPickFor(plantId, luck.get().lastRoll);
    if (!outcome?.luckyRolls) throw new Error("No lucky pick to use on this plant.");
    luck.set({ ...outcome.counters, lastRoll: outcome.lastRoll });
    setRolledRarity(plantId, outcome.rarity, outcome.luckyRolls);
    return { rarity: outcome.rarity, luckyRolls: outcome.luckyRolls, ...(outcome.pity ? { pity: true } : {}) };
  },
};

/** A signed-in player's luck and limit, as the server just sent them. */
export function applyPlayerLuck({ plantTimes, donationTimes, ...counters }: PlayerLuck) {
  luck.set(counters);
  limitLog.set({ plants: plantTimes, donations: donationTimes });
}

/** Takes in the server's answer: the plant (new or changed) and the luck after it. */
function applied(result: PlantResult): InventoryPlant {
  if (!result.ok) throw new Error(result.reason);
  applyPlayerLuck(result.luck);
  const plant = plantFromRow(result.plant);
  upsertPlant(plant);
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
