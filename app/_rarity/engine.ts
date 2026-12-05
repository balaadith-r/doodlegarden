import type { Bounds } from "../_drawing/drawing";
import { RARITIES, type Rarity } from "./rarity";

/**
 * How likely each tier is. Any positive numbers work: each tier's chance is its
 * share of the total, so they don't have to add up to 100.
 */
export type RarityOdds = Record<Rarity, number>;

/** Everything the engine is told about the plant being created. */
export type RarityRollInput = {
  name: string;
  /** The drawing's strokes, packed (app/_drawing/packed.ts: unpackStrokes reads them). */
  drawing: string;
  /** Where the ink is inside the drawing box. */
  bounds: Bounds;
};

/** What the engine decides for that plant. */
export type RarityRollResult = {
  rarity: Rarity;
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
};

/** TEMPORARY placeholder odds (out of 100) until the real engine is in. */
const PLACEHOLDER_ODDS: RarityOdds = {
  abysmal: 15,
  common: 45,
  rare: 25,
  mythic: 10,
  legendary: 4,
  "ultra-legendary": 1,
};

/** TEMPORARY: a plain weighted random pick in the browser, ignoring the plant. */
const placeholderEngine: RarityEngine = {
  odds: PLACEHOLDER_ODDS,
  async roll() {
    let roll = Math.random() * oddsTotal(PLACEHOLDER_ODDS);
    for (const rarity of RARITIES) {
      roll -= PLACEHOLDER_ODDS[rarity];
      if (roll < 0) return { rarity };
    }
    return { rarity: "common" };
  },
};

export const rarityEngine: RarityEngine = placeholderEngine;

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
