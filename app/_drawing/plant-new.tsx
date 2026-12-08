"use client";

import { SiteHeader } from "../_components/site-header";
import { unrolledPlants, useInventory } from "../_inventory/inventory";
import { pendingReveal } from "../_rarity/pending-reveal";
import { RarityReveal } from "../_rarity/rarity-reveal";
import { PlantCreator } from "./plant-creator";

/**
 * Plant New, with its nav bar: draw and name a plant, then, after Create,
 * reveal its rarity on the same page. While drawing, the nav works (leaving
 * keeps the draft). The reveal locks the whole nav: Proceed is the only way
 * out, and it stays until then, even across a reload.
 *
 * A plant not rolled yet always gets its reveal, even on another device (it
 * waits on the server, TODO 102); after its SPIN, pendingReveal keeps the
 * reveal up until Proceed.
 */
export function PlantNew() {
  const pendingId = pendingReveal.useValue();
  const plants = useInventory();
  const waiting = unrolledPlants.useValue()[0];
  const revealed = pendingId ? plants.find((candidate) => candidate.id === pendingId) : undefined;
  const plant = waiting ?? revealed;
  return (
    <>
      <SiteHeader current="Plant New" locked={plant !== undefined} />
      {/* The same key once it's rolled, so the reveal carries on spinning. */}
      {plant ? <RarityReveal key={plant.id} plant={plant} rolled={revealed && !waiting ? (revealed.luckyRolls ?? [revealed.rarity]) : null} /> : <PlantCreator />}
    </>
  );
}
