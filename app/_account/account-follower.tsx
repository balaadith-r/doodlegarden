"use client";

import { useAccountState } from "./account";

/**
 * Starts following who's signed in as soon as any page opens. Without it,
 * only pages that show the account (Me, Inventory, Nursery) started it, so a
 * garden or Plant New opened first didn't know whose plants to show.
 */
export function AccountFollower() {
  useAccountState();
  return null;
}
