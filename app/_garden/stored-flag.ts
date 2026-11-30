import { createStoredJson } from "../_lib/stores";

/**
 * Set once the viewer has panned or zoomed, which retires the how-to hint.
 * Uses the shared store in app/_lib/stores.ts, so any fix to saving lands in
 * one place. (An older copy of the app saved this as "on"/"off"; that reads
 * as not set, so the hint shows one more time until the next pan.)
 */
export const hintDismissedFlag = createStoredJson<boolean>("garden:hint-dismissed", false, (stored) => stored === true);
