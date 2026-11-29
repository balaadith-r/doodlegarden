import { createStoredJson } from "../_lib/stores";

/**
 * Admin tools: test-only controls for the owner, never for players.
 *
 * They are on only when BOTH hold:
 * 1. This is a development build (`next dev`). A built site (`next build`,
 *    which is what gets published) is always "production", so they are
 *    switched off and their code is dead there, whatever else is set.
 * 2. NEXT_PUBLIC_ADMIN_TOOLS=on is set in .env.local. That file never leaves
 *    this computer (.gitignore skips every .env file), so someone else running
 *    the project from the repo does not get them either.
 *
 * While the dev server runs, anyone who can open it (say, another device on
 * the same Wi-Fi) sees them too, the same as the rest of the dev site.
 *
 * FUTURE: once there are accounts and a server, admin should become a role on
 * the owner's account that the server checks. The server must also never
 * trust a rarity sent from the browser: rolls happen there (see engine.ts),
 * and these tools only ever change what this page shows.
 */
export const ADMIN_TOOLS = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_ADMIN_TOOLS === "on";

/**
 * Admin: keeps the rarity reveal on Plant New after Proceed, so it can be
 * tested again and again without drawing a new plant.
 */
export const revealLock = createStoredJson<boolean>("admin:lock-reveal", false, (stored) => stored === true);
