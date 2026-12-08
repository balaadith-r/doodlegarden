import { useCallback, useEffect, useState } from "react";
import { dataOwner } from "../_lib/stores";
import { supabaseBrowser } from "../_lib/supabase/browser";
import { RARITIES, RARITY_LABELS, type Rarity } from "../_rarity/rarity";

/**
 * Leaderboards (TODO 17), the Nursery's Leaderboards tab. Each board is
 * worked out by the database (leaderboard, migrations 0008 and 0009) and
 * loaded a stretch at a time as the list scrolls; anyone, guests too, can look.
 */
export type Board = "rarest" | "plants" | "donated" | "popular" | Rarity;

type BoardInfo = { key: Board; label: string; column: string; info: string };

// Rarity boards, best first: each counts your own plants of that rarity.
const BY_RARITY: BoardInfo[] = [...RARITIES].reverse().map((rarity) => ({
  key: rarity,
  label: RARITY_LABELS[rarity],
  column: "Plants",
  info: `Your own ${RARITY_LABELS[rarity]} plants you still have. Nursery copies don't count.`,
}));

/** The boards in the menu, in two groups: each board's name, its last column, and what the column's info says. */
export const BOARD_GROUPS: { label: string; boards: BoardInfo[] }[] = [
  {
    label: "Overall",
    boards: [
      { key: "rarest", label: "Rarest Garden", column: "Points", info: "Sum of your 25 rarest plants.\nCommon 1 · Rare 2 · Mythic 4 · Legendary 6 · Ultra 25" },
      { key: "plants", label: "Most Plants", column: "Plants", info: "Plants you drew and still have. Deleted plants and Nursery copies don't count." },
      { key: "donated", label: "Most Donated", column: "Donated", info: "Plants you've donated to the Nursery." },
      { key: "popular", label: "Most Popular", column: "Taken", info: "How many times other players took your donated plants from the Nursery." },
    ],
  },
  { label: "By rarity", boards: BY_RARITY },
];

export const BOARDS = BOARD_GROUPS.flatMap((group) => group.boards);

export type BoardRow = { place: number; username: string; score: number; me: boolean };

export type BoardState = {
  rows: BoardRow[];
  /** Everyone ranked on the board (a score above 0). */
  total: number;
  /** Signed in: your place (null with a score of 0, so not ranked). Null for guests. */
  me: { place: number | null; score: number } | null;
  loaded: boolean;
  /** The board couldn't be loaded. */
  failed: boolean;
  /** Loads the next stretch of rows, if there are more. */
  more: () => void;
};

// Rows asked for at a time.
const STRETCH = 50;

type Loaded = { key: string; rows: BoardRow[]; total: number; me: BoardState["me"]; failed?: boolean };

async function fetchRows(board: Board, start: number) {
  const { data, error } = await supabaseBrowser().rpc("leaderboard", { board, start_index: start, row_count: STRETCH });
  if (error || typeof data !== "object" || data === null) return null;
  const page = data as Record<string, unknown>;
  const rows = (Array.isArray(page.rows) ? page.rows : []).flatMap((value) => {
    const row = value as Record<string, unknown>;
    return typeof row?.username === "string" ? [{ place: Number(row.place) || 0, username: row.username, score: Number(row.score) || 0, me: row.me === true }] : [];
  });
  const me = page.me as Record<string, unknown> | null;
  return {
    rows,
    total: Number(page.total) || 0,
    me: me && typeof me === "object" ? { place: typeof me.place === "number" ? me.place : null, score: Number(me.score) || 0 } : null,
  };
}

/** One board, from the top, growing as `more` is called. */
export function useBoard(board: Board): BoardState {
  const owner = dataOwner.useValue();
  const ownerKey = typeof owner === "object" ? owner.id : owner;
  // Rows belong to the board and player they were asked for, so switching either never mixes them.
  const key = `${board}:${ownerKey}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    // Who's asking decides which row is "me", so wait until that's known.
    if (ownerKey === "loading") return;
    let cancelled = false;
    void fetchRows(board, 0).then((result) => {
      if (!cancelled) setLoaded(result ? { key, ...result } : { key, rows: [], total: 0, me: null, failed: true });
    });
    return () => {
      cancelled = true;
    };
  }, [board, ownerKey, key]);

  const current = loaded?.key === key ? loaded : null;
  const more = useCallback(() => {
    if (!current || loadingMore || current.rows.length >= current.total) return;
    setLoadingMore(true);
    void fetchRows(board, current.rows.length).then((result) => {
      setLoadingMore(false);
      if (!result) return;
      setLoaded((latest) => (latest?.key === key ? { ...latest, rows: [...latest.rows, ...result.rows], total: result.total } : latest));
    });
  }, [board, current, key, loadingMore]);

  return { rows: current?.rows ?? [], total: current?.total ?? 0, me: current?.me ?? null, loaded: current !== null, failed: current?.failed === true, more };
}
