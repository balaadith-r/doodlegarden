/**
 * The most original plants (drawn by the player) an inventory can hold,
 * deleted ones not counted. Nursery copies don't count. Once full, Create
 * waits until an original is deleted. It keeps the originals small enough to
 * load in one go (Supabase answers at most 1000 rows a question, TODO 96) and
 * the database inside the free tier. Shared by the browser and the server,
 * which is the one that refuses.
 */
export const INVENTORY_MAX = 500;
