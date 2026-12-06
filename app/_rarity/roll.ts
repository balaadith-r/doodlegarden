import { RARITIES, rarityRank, type Rarity } from "./rarity";

/**
 * The roll itself, with pity and lucky picks: plain functions, the same for a
 * guest (run in the browser, engine.ts) and a signed-in player (run on the
 * server, app/_inventory/plant-actions.ts, which keeps the counters).
 */

/**
 * How likely each tier is. Any positive numbers work: each tier's chance is its
 * share of the total, so they don't have to add up to 100.
 */
export type RarityOdds = Record<Rarity, number>;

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

/**
 * - Pity: rolls in a row without Legendary or better. The PITY_AT-th such
 *   roll is guaranteed Legendary or better, then it starts again.
 * - Lucky picks ("Abysmal luck"): every Abysmal kept earns a point;
 *   ABYSMALS_PER_PICK points make one lucky pick, which turns a new plant's
 *   roll into the best of three. A lucky pick is one roll for pity, like any
 *   other.
 */
export const PITY_AT = 25;
export const ABYSMALS_PER_PICK = 3;

export type Counters = {
  /** Rolls since the last Legendary or better. */
  sincePity: number;
  /** Abysmals kept and not yet spent on lucky picks. */
  abysmals: number;
};

/**
 * The latest roll, until it's revealed: which plant, its tier, and the
 * counters from just before it. A lucky pick re-rolls from there, and the
 * reveal shows the counters from before (so nothing gives the result away).
 */
export type LastRoll = { plantId: string; rarity: Rarity; before: Counters; lucky: boolean };

/** Legendary or better: what pity guarantees. */
const PITY_TIERS: Rarity[] = ["legendary", "ultra-legendary"];
const isPity = (rarity: Rarity) => PITY_TIERS.includes(rarity);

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

/** The counters after a roll that kept `rarity`, from the counters before it. */
function countersAfter(before: Counters, rarity: Rarity, spentPick: boolean): Counters {
  return {
    sincePity: isPity(rarity) ? 0 : before.sincePity + 1,
    abysmals: before.abysmals - (spentPick ? ABYSMALS_PER_PICK : 0) + (rarity === "abysmal" ? 1 : 0),
  };
}

export type RollOutcome = { rarity: Rarity; pity: boolean; counters: Counters; lastRoll: LastRoll; luckyRolls?: Rarity[] };

/** A new plant's roll. Pure luck: the drawing never changes the odds. */
export function rollFor(plantId: string, before: Counters): RollOutcome {
  let rarity = pickTier(ODDS);
  // The PITY_AT-th roll in a row without Legendary or better gets one
  // (Legendary or Ultra, by their odds).
  const pity = before.sincePity >= PITY_AT - 1 && !isPity(rarity);
  if (pity) rarity = pickTier(ODDS, PITY_TIERS);
  return { rarity, pity, counters: countersAfter(before, rarity, false), lastRoll: { plantId, rarity, before, lucky: false } };
}

/**
 * A lucky pick on the latest plant (before its reveal): its roll becomes the
 * first of three, and it keeps the best. Null if there's no pick to use on it.
 */
export function luckyPickFor(plantId: string, last: LastRoll | undefined): RollOutcome | null {
  if (!last || last.plantId !== plantId || last.lucky || last.before.abysmals < ABYSMALS_PER_PICK) return null;
  const rolls = [last.rarity, pickTier(ODDS), pickTier(ODDS)];
  let rarity = best(rolls);
  // Pity still guarantees the best pointer (the first roll already had it).
  const pity = last.before.sincePity >= PITY_AT - 1 && !isPity(rarity);
  if (pity) rolls[rolls.indexOf(rarity)] = rarity = pickTier(ODDS, PITY_TIERS);
  return { rarity, pity, counters: countersAfter(last.before, rarity, true), lastRoll: { ...last, rarity, lucky: true }, luckyRolls: rolls };
}

/** Reads stored counters, keeping them in range. */
export function parseCounters(value: unknown): Counters {
  const count = (field: unknown) => (typeof field === "number" && Number.isFinite(field) ? Math.max(0, Math.floor(field)) : 0);
  const { sincePity, abysmals } = (typeof value === "object" && value !== null ? value : {}) as Partial<Counters>;
  return { sincePity: Math.min(count(sincePity), PITY_AT - 1), abysmals: count(abysmals) };
}
