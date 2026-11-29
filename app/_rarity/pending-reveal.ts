import { createStoredJson } from "../_lib/stores";

/**
 * The plant just created, waiting for its rarity to be revealed over the
 * garden. Saved, so reloading the page brings the reveal back: only Proceed
 * ends it. Its rarity was already decided at Create, so nothing can reroll it.
 */
export const pendingReveal = createStoredJson<string | null>("garden:reveal", null, (stored) => (typeof stored === "string" ? stored : null));
