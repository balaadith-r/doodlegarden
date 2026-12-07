import { useEffect, useState } from "react";
import { FULL_BOX } from "../_drawing/drawing";
import { isBounds, type InventoryPlant } from "../_inventory/inventory";
import { createMemoryValue } from "../_lib/stores";
import { supabaseBrowser } from "../_lib/supabase/browser";
import { isRarity } from "../_rarity/rarity";
import { parsePlacements, type Placement } from "./layout";

/**
 * Visiting another player's garden (TODO 69, 79): look only. Anyone, guests
 * too, can visit; the garden comes straight from the database
 * (public_garden, supabase/migrations/0005_public_gardens.sql).
 *
 * While a visit is on, Home (the house button) leads back to their garden.
 * The visit ends when your own garden shows: its back arrow, Use, or any
 * other way home.
 */
export const visiting = createMemoryValue<string | null>(null);

/** Where a player's garden is. */
export function gardenHref(username: string) {
  return `/garden?name=${encodeURIComponent(username)}`;
}

/** Home: the garden being visited, or your own. */
export function useHomeHref() {
  const name = visiting.useValue();
  return name ? gardenHref(name) : "/";
}

export type VisitedGarden = { username: string; plants: InventoryPlant[]; placements: Placement[] };

type GardenRow = {
  username: string;
  placements: unknown;
  plants: { id: string; name: string; drawing: string; bounds: unknown; rarity: string; artist: string | null }[];
};

function gardenFrom(row: GardenRow): VisitedGarden {
  const plants = (row.plants ?? []).map(
    (plant): InventoryPlant => ({
      id: plant.id,
      name: plant.name,
      drawing: plant.drawing,
      bounds: isBounds(plant.bounds) ? plant.bounds : FULL_BOX,
      rarity: isRarity(plant.rarity) ? plant.rarity : "common",
      artist: plant.artist,
      createdAt: 0,
    }),
  );
  return { username: row.username, plants, placements: parsePlacements(row.placements) };
}

export type GardenVisit = { status: "loading" } | { status: "missing" } | { status: "failed" } | { status: "ready"; garden: VisitedGarden };

/** Loads a player's garden by username (any letter case). */
export function useVisitedGarden(name: string): GardenVisit {
  const [result, setResult] = useState<{ name: string; visit: GardenVisit } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabaseBrowser().rpc("public_garden", { name });
      if (cancelled) return;
      const visit: GardenVisit = error ? { status: "failed" } : data ? { status: "ready", garden: gardenFrom(data as GardenRow) } : { status: "missing" };
      setResult({ name, visit });
    })();
    return () => {
      cancelled = true;
    };
  }, [name]);

  return result?.name === name ? result.visit : { status: "loading" };
}
