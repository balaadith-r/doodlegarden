"use client";

import { useState } from "react";
import type { InventoryPlant } from "../_inventory/inventory";
import { rarityEngine } from "../_rarity/engine";
import { RARITIES, RARITY_LABELS, type Rarity } from "../_rarity/rarity";
import type { LandingSpot } from "../_rarity/rarity-wheel";
import { revealLock } from "./admin";

/**
 * Admin tools on the rarity reveal (only rendered when ADMIN_TOOLS is on).
 * - Lock page: Proceed still goes home, but the reveal stays waiting on
 *   Plant New instead of finishing.
 * - Land on: the tier the next re-roll lands on, or Random to roll through the
 *   rarity engine with its real odds.
 * - Spot: where in that tier's wedge it lands: Random (the normal mix,
 *   sometimes a close call), Close call (always near an edge), or Middle.
 * - Re-roll: resets the wheel for another go. When the pointer lands, that
 *   rarity is saved onto the plant (applyAdminRarity), so the latest plant
 *   always has the latest rarity spun.
 */
export function RevealAdminBar({ plant, onReroll }: { plant: InventoryPlant; onReroll: (rarity: Rarity, spot: LandingSpot) => void }) {
  const locked = revealLock.useValue();
  const [landOn, setLandOn] = useState<Rarity | "random">("random");
  const [spot, setSpot] = useState<LandingSpot>("random");

  async function reroll() {
    if (landOn !== "random") {
      onReroll(landOn, spot);
      return;
    }
    const { rarity } = await rarityEngine.roll({ name: plant.name, drawing: plant.drawing, bounds: plant.bounds });
    onReroll(rarity, spot);
  }

  return (
    <div aria-label="Admin tools" className="admin-bar" role="group">
      <span className="admin-bar-title">Admin</span>
      <label className="admin-bar-row">
        <input checked={locked} onChange={(event) => revealLock.set(event.target.checked)} type="checkbox" />
        Lock page
      </label>
      <label className="admin-bar-row">
        Land on
        <select onChange={(event) => setLandOn(event.target.value as Rarity | "random")} value={landOn}>
          <option value="random">Random</option>
          {RARITIES.map((rarity) => (
            <option key={rarity} value={rarity}>
              {RARITY_LABELS[rarity]}
            </option>
          ))}
        </select>
      </label>
      <label className="admin-bar-row">
        Spot
        <select onChange={(event) => setSpot(event.target.value as LandingSpot)} value={spot}>
          <option value="random">Random</option>
          <option value="edge">Close call</option>
          <option value="middle">Middle</option>
        </select>
      </label>
      <button className="admin-bar-button" onClick={reroll} type="button">
        Re-roll
      </button>
    </div>
  );
}
