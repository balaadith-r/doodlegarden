import { createStoredJson } from "../_lib/stores";

/**
 * The plant just created, waiting for its rarity to be revealed over the
 * garden. Saved, so reloading the page brings the reveal back: only Proceed
 * ends it. The roll happens once, at SPIN (a plant can't be rolled twice).
 */
export const pendingReveal = createStoredJson<string | null>("garden:reveal", null, (stored) => (typeof stored === "string" ? stored : null));
