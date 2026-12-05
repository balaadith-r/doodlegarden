"use client";

import { adminResetLimits, useLimitLeft } from "../_lib/daily-limits";
import { ABYSMALS_PER_PICK, luck, luckyPicks, PITY_AT, useLuck } from "../_rarity/luck";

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
      <button className="admin-bar-button" onClick={() => luck.set({ ...state, abysmals: state.abysmals + ABYSMALS_PER_PICK })} type="button">
        +3 Abysmals
      </button>
      <button className="admin-bar-button" onClick={() => luck.set({ ...state, sincePity: PITY_AT - 1 })} type="button">
        Pity next
      </button>
      <button className="admin-bar-button" onClick={adminResetLimits} type="button">
        Reset limits
      </button>
    </div>
  );
}
