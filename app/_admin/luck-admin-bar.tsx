"use client";

import { adminSetLuck } from "../_inventory/plant-actions";
import { adminResetLimits, useLimitLeft } from "../_lib/daily-limits";
import { applyPlayerLuck } from "../_rarity/engine";
import { ABYSMALS_PER_PICK, luck, luckyPicks, PITY_AT, useLuck, type Counters } from "../_rarity/luck";

/** A guest's luck is changed here; a signed-in player's on the server (dev only). */
async function change(change: { counters?: Counters; resetLimit?: boolean }) {
  if (!luck.isPlayer()) {
    if (change.counters) luck.update((current) => ({ ...current, ...change.counters }));
    if (change.resetLimit) adminResetLimits();
    return;
  }
  const result = await adminSetLuck(change);
  if (result) applyPlayerLuck(result);
  if (change.resetLimit) adminResetLimits();
}

/**
 * Admin tools on Plant New (only rendered when ADMIN_TOOLS is on), for
 * testing luck before its buttons are designed:
 * - shows the pity counter, lucky pick points and today's limits;
 * - +3 Abysmals: earns a lucky pick (offered on the next reveal);
 * - Pity next: the next roll is the 25th without Legendary or better;
 * - Reset limits: forgets today's plants and donations.
 */
export function LuckAdminBar() {
  const state = useLuck();
  const plants = useLimitLeft("plants");
  const donations = useLimitLeft("donations");
  const picks = luckyPicks(state);

  return (
    <div aria-label="Admin tools" className="admin-bar admin-luck" role="group">
      <span className="admin-bar-title">Admin · Luck</span>
      <span>
        Pity {state.sincePity}/{PITY_AT}
      </span>
      <span>
        Abysmals {picks.progress}/{ABYSMALS_PER_PICK}, picks {picks.ready}
      </span>
      <span>
        Left today: {plants.left} plants, {donations.left} donations
      </span>
      <button className="admin-bar-button" onClick={() => void change({ counters: { sincePity: state.sincePity, abysmals: state.abysmals + ABYSMALS_PER_PICK } })} type="button">
        +3 Abysmals
      </button>
      <button className="admin-bar-button" onClick={() => void change({ counters: { sincePity: PITY_AT - 1, abysmals: state.abysmals } })} type="button">
        Pity next
      </button>
      <button className="admin-bar-button" onClick={() => void change({ resetLimit: true })} type="button">
        Reset limits
      </button>
    </div>
  );
}
