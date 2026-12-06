import type { Bounds } from "../_drawing/drawing";
import { setRolledRarity } from "../_inventory/inventory";
import { luck, ABYSMALS_PER_PICK, PITY_AT, type Counters } from "./luck";
import { RARITIES, rarityRank, type Rarity } from "./rarity";

/**
 * How likely each tier is. Any positive numbers work: each tier's chance is its
 * share of the total, so they don't have to add up to 100.
 */
export type RarityOdds = Record<Rarity, number>;

/** Everything the engine is told about the plant being created. */
export type RarityRollInput = {
  /** The new plant's id: a lucky pick can be used on it until it's revealed. */
  id: string;
  name: string;
  /** The drawing's strokes, packed (app/_drawing/packed.ts: unpackStrokes reads them). */
  drawing: string;
  /** Where the ink is inside the drawing box. */
  bounds: Bounds;
};

/** What the engine decides for that plant. */
export type RarityRollResult = {
  rarity: Rarity;
  /** A lucky pick: the three pointers' tiers, in the order they go off. `rarity` is the best of them. */
  luckyRolls?: Rarity[];
  /** Pity stepped in: this roll was guaranteed Legendary or better. */
  pity?: boolean;
};

/**
 * The one place rarity comes from. The rest of the game only talks to this
 * shape:
 * - Create calls `roll` once for each new plant and saves the result with it.
 * - The reveal wheel and the rarity index draw `odds`.
 *
 * To plug in the real engine, write one with these two members and point
 * `rarityEngine` at it below. `roll` already returns a promise, so it can be a
 * call to a server; once there is one, the roll must happen there, or players
 * could pick their own rarity.
 */
export type RarityEngine = {
  odds: RarityOdds;
  roll(input: RarityRollInput): Promise<RarityRollResult>;
  /**
   * Spends a lucky pick on the plant just created (before its reveal): its
   * roll becomes the first of three, and the plant keeps the best. Saves the
   * new rarity onto the plant.
   */
  spendLuckyPick(plantId: string): Promise<RarityRollResult>;
};

/**
 * The odds, as weights out of 1,000. Each tier's chance is its share of the
 * total: Abysmal 10%, Common 45%, Rare 27%, Mythic 11%, Legendary 5.5%,
 * Ultra Legendary 1.5% (TODO 72). Simulated with pity and lucky spins: a
 * Legendary or better every few days and an Ultra about every 53 plants
 * (two weeks at ~4 plants a day), and a lucky spin about every 31 plants.
 */
export const ODDS: RarityOdds = {
  abysmal: 100,
  common: 450,
  rare: 270,
  mythic: 110,
  legendary: 55,
  "ultra-legendary": 15,
};

/** Legendary or better: what pity guarantees. */
const PITY_TIERS: Rarity[] = ["legendary", "ultra-legendary"];

/** One weighted pick, nothing saved. Also used by the admin re-roll. */
export function pickTier(odds: RarityOdds, tiers: readonly Rarity[] = RARITIES): Rarity {
  const total = tiers.reduce((sum, rarity) => sum + Math.max(0, odds[rarity]), 0);
  let roll = Math.random() * total;
  for (const rarity of tiers) {
    roll -= Math.max(0, odds[rarity]);
    if (roll < 0) return rarity;
  }
  return tiers[tiers.length - 1];
}

const best = (tiers: Rarity[]) => tiers.reduce((a, b) => (rarityRank(b) > rarityRank(a) ? b : a));

/**
 * Pure luck: the drawing doesn't change the odds. Pity and lucky picks are
 * tracked per player (luck.ts).
 *
 * TEMPORARY: runs in the browser with the rest of the pretend server. With
 * the backend (TODO 16) this exact logic moves to the server, which keeps the
 * counters, so nobody can choose their own rarity.
 */
const isPity = (rarity: Rarity) => PITY_TIERS.includes(rarity);

/** The counters after a roll that kept `rarity`, from the counters before it. */
function countersAfter(before: Counters, rarity: Rarity, spentPick: boolean): Counters {
  return {
    sincePity: isPity(rarity) ? 0 : before.sincePity + 1,
    abysmals: before.abysmals - (spentPick ? ABYSMALS_PER_PICK : 0) + (rarity === "abysmal" ? 1 : 0),
  };
}

const engine: RarityEngine = {
  odds: ODDS,
  async roll({ id }) {
    const state = luck.get();
    const before = { sincePity: state.sincePity, abysmals: state.abysmals };
    let rarity = pickTier(ODDS);
    // The PITY_AT-th roll in a row without Legendary or better gets one
    // (Legendary or Ultra, by their odds).
    const pity = before.sincePity >= PITY_AT - 1 && !isPity(rarity);
    if (pity) rarity = pickTier(ODDS, PITY_TIERS);
    luck.set({ ...countersAfter(before, rarity, false), lastRoll: { plantId: id, rarity, before, lucky: false } });
    return { rarity, ...(pity ? { pity } : {}) };
  },

  async spendLuckyPick(plantId) {
    const state = luck.get();
    const last = state.lastRoll;
    if (!last || last.plantId !== plantId || last.lucky || last.before.abysmals < ABYSMALS_PER_PICK) throw new Error("No lucky pick to use on this plant.");
    const rolls = [last.rarity, pickTier(ODDS), pickTier(ODDS)];
    let rarity = best(rolls);
    // Pity still guarantees the best pointer (the first roll already had it).
    const pity = last.before.sincePity >= PITY_AT - 1 && !isPity(rarity);
    if (pity) rolls[rolls.indexOf(rarity)] = rarity = pickTier(ODDS, PITY_TIERS);
    luck.set({ ...countersAfter(last.before, rarity, true), lastRoll: { ...last, rarity, lucky: true } });
    setRolledRarity(plantId, rarity, rolls);
    return { rarity, luckyRolls: rolls, ...(pity ? { pity } : {}) };
  },
};

export const rarityEngine: RarityEngine = engine;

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
