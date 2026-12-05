import { useSyncExternalStore } from "react";
import { createStoredJson } from "./stores";

/**
 * Reduce Motion, from the Me page's settings: turns off the garden ambiance
 * (sway, wind, leaves and insects), the rarity wheel's spin (it lands at
 * once, like skip) and the confetti, without changing the device's own
 * setting.
 *
 * null means the player hasn't touched it, so it follows the device's
 * reduced-motion setting. Ticking or unticking it saves true or false, which
 * then wins over the device. Kept in this browser, like the other settings.
 */
export const reduceMotionSetting = createStoredJson<boolean | null>("settings:reduce-motion", null, (stored) => (typeof stored === "boolean" ? stored : null));

const DEVICE_QUERY = "(prefers-reduced-motion: reduce)";

function deviceReducesMotion() {
  return typeof window !== "undefined" && window.matchMedia(DEVICE_QUERY).matches;
}

function subscribeToDevice(listener: () => void) {
  const query = window.matchMedia(DEVICE_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Whether motion is off right now: the player's choice, or else the device's. */
export function motionReduced() {
  return reduceMotionSetting.get() ?? deviceReducesMotion();
}

/** The same, kept up to date as either setting changes. */
export function useMotionReduced() {
  const choice = reduceMotionSetting.useValue();
  const device = useSyncExternalStore(subscribeToDevice, deviceReducesMotion, () => false);
  return choice ?? device;
}
