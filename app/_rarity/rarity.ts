/**
 * Rarity tiers, lowest to highest. Their colours live in globals.css
 * (--rarity-*), next to the rest of the palette. How likely each one is, and
 * how a plant gets one, is the engine's job: see engine.ts.
 */
export const RARITIES = ["abysmal", "common", "rare", "mythic", "legendary", "ultra-legendary"] as const;

export type Rarity = (typeof RARITIES)[number];

export const RARITY_LABELS: Record<Rarity, string> = {
  abysmal: "Abysmal",
  common: "Common",
  rare: "Rare",
  mythic: "Mythic",
  legendary: "Legendary",
  "ultra-legendary": "Ultra Legendary",
};

export function isRarity(value: unknown): value is Rarity {
  return typeof value === "string" && (RARITIES as readonly string[]).includes(value);
}

/** Higher is rarer. */
export function rarityRank(rarity: Rarity) {
  return RARITIES.indexOf(rarity);
}
