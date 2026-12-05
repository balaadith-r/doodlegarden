"use client";

import { useState } from "react";
import { pickTier, rarityEngine } from "../_rarity/engine";
import { RARITIES, RARITY_LABELS, rarityRank, type Rarity } from "../_rarity/rarity";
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
 * - Lucky: the re-roll is a lucky pick (three pointers; the plant keeps the
 *   best). With a fixed tier, that's the best of the three.
 * - Re-roll: resets the wheel for another go. Rolls here never touch the
 *   player's pity or lucky pick counters. When the pointer lands, that
 *   rarity is saved onto the plant (applyAdminRarity), so the latest plant
 *   always has the latest rarity spun.
 */
export function RevealAdminBar({ onReroll }: { onReroll: (results: Rarity[], spot: LandingSpot) => void }) {
  const locked = revealLock.useValue();
  const [landOn, setLandOn] = useState<Rarity | "random">("random");
  const [spot, setSpot] = useState<LandingSpot>("random");
  const [lucky, setLucky] = useState(false);

  function reroll() {
    const odds = rarityEngine.odds;
    if (!lucky) {
      onReroll([landOn === "random" ? pickTier(odds) : landOn], spot);
      return;
    }
    if (landOn === "random") {
      onReroll([pickTier(odds), pickTier(odds), pickTier(odds)], spot);
      return;
    }
    // The chosen tier is the best of three: the other two are no higher.
    const lower = RARITIES.filter((rarity) => rarityRank(rarity) <= rarityRank(landOn));
    const results = [pickTier(odds, lower), pickTier(odds, lower)];
    results.splice(Math.floor(Math.random() * 3), 0, landOn);
    onReroll(results, spot);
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
      <label className="admin-bar-row">
        <input checked={lucky} onChange={(event) => setLucky(event.target.checked)} type="checkbox" />
        Lucky
      </label>
      <button className="admin-bar-button" onClick={reroll} type="button">
        Re-roll
      </button>
    </div>
  );
}
