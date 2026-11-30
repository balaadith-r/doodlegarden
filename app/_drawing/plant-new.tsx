"use client";

import { SiteHeader } from "../_components/site-header";
import { useInventory } from "../_inventory/inventory";
import { pendingReveal } from "../_rarity/pending-reveal";
import { RarityReveal } from "../_rarity/rarity-reveal";
import { PlantCreator } from "./plant-creator";

/**
 * Plant New, with its nav bar: draw and name a plant, then, after Create,
 * reveal its rarity on the same page. While drawing, the nav works (leaving
 * keeps the draft). The reveal locks the whole nav: Proceed is the only way
 * out, and it stays until then, even across a reload.
 */
export function PlantNew() {
  const pendingId = pendingReveal.useValue();
  const plants = useInventory();
  const plant = pendingId ? plants.find((candidate) => candidate.id === pendingId) : undefined;
  return (
    <>
      <SiteHeader current="Plant New" locked={plant !== undefined} />
      {plant ? <RarityReveal key={plant.id} plant={plant} /> : <PlantCreator />}
    </>
  );
}
