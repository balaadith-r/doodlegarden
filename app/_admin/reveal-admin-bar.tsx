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
 * - Same wedge (lucky only): two or all three pointers land in the same tier
 *   (the Land on tier, or a random one), to check they never overlap.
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
  const [sharing, setSharing] = useState<0 | 2 | 3>(0);

  function reroll() {
    const odds = rarityEngine.odds;
    if (!lucky) {
      onReroll([landOn === "random" ? pickTier(odds) : landOn], spot);
      return;
    }
    if (sharing) {
      const tier = landOn === "random" ? pickTier(odds) : landOn;
      // The odd one out (sharing two) is no higher, so the shared tier is kept.
      const lower = RARITIES.filter((rarity) => rarityRank(rarity) <= rarityRank(tier) && rarity !== tier);
      const results: Rarity[] = sharing === 3 || lower.length === 0 ? [tier, tier, tier] : [tier, tier];
      if (results.length === 2) results.splice(Math.floor(Math.random() * 3), 0, pickTier(odds, lower));
      onReroll(results, spot);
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
      <label className="admin-bar-row">
        Same wedge
        <select disabled={!lucky} onChange={(event) => setSharing(Number(event.target.value) as 0 | 2 | 3)} value={sharing}>
          <option value={0}>Off</option>
          <option value={2}>Two</option>
          <option value={3}>All three</option>
        </select>
      </label>
      <button className="admin-bar-button" onClick={reroll} type="button">
        Re-roll
      </button>
    </div>
  );
}
