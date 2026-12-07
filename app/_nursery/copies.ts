import type { Bounds } from "../_drawing/drawing";
import type { Rarity } from "../_rarity/rarity";

/**
 * A Nursery copy as the inventory loads it: the listing it points to, and its
 * artist's current name and signature (so they're always the latest).
 */
export type CopyRow = {
  id: string;
  created_at: string;
  listing: {
    id: string;
    name: string;
    drawing: string;
    bounds: Bounds;
    rarity: Rarity;
    artist: { username: string; signature: string } | null;
  } | null;
};

export const COPY_COLUMNS = "id, created_at, listing:listings(id, name, drawing, bounds, rarity, artist:profiles(username, signature))";
