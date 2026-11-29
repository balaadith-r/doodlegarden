"use client";

import { useInventory } from "../_inventory/inventory";
import { pendingReveal } from "../_rarity/pending-reveal";
import { RarityReveal } from "../_rarity/rarity-reveal";
import { PlantCreator } from "./plant-creator";

/**
 * Plant New: draw and name a plant, then, after Create, reveal its rarity on
 * the same page. The reveal stays until Proceed, even across a reload or a
 * trip to another page.
 */
export function PlantNew() {
  const pendingId = pendingReveal.useValue();
  const plants = useInventory();
  const plant = pendingId ? plants.find((candidate) => candidate.id === pendingId) : undefined;
  return plant ? <RarityReveal key={plant.id} plant={plant} /> : <PlantCreator />;
}
