import { useEffect, useState } from "react";
import { createPlayerStore, createStoredJson, dataOwner, useHydrated } from "./stores";

/**
 * How many plants a player can create, and donate to the Nursery, in any 24
 * hours. Generous enough that normal play never meets them; they stop
 * spamming drawings to farm rare rolls, and stop farmed plants flooding the
 * Nursery. A rolling 24 hours (each slot frees up a day after it was used),
 * so there's no midnight rush.
 *
 * A guest's are counted in this browser. A signed-in player's plants are
 * counted by the server, which refuses the 26th (this copy only shows it, see
 * player-data.ts). Donations are still counted here until the Nursery moves
 * to the server (TODO 16, stage 4).
 */
export const DAILY_LIMITS = { plants: 25, donations: 5 };

export type LimitKind = keyof typeof DAILY_LIMITS;

const DAY_MS = 24 * 60 * 60 * 1000;

export type Log = Record<LimitKind, number[]>;

const EMPTY: Log = { plants: [], donations: [] };

export function parseLog(stored: unknown): Log {
  if (typeof stored !== "object" || stored === null) return EMPTY;
  const times = (value: unknown) => (Array.isArray(value) ? value.filter((time): time is number => typeof time === "number" && Number.isFinite(time)) : []);
  const { plants, donations } = stored as Partial<Log>;
  return { plants: times(plants), donations: times(donations) };
}

export const limitLog = createPlayerStore(createStoredJson<Log>("game:daily-limits", EMPTY, parseLog), EMPTY);
const log = limitLog;

function recent(times: number[], now: number) {
  return times.filter((time) => now - time < DAY_MS);
}

/** How many are left right now, and when the next one frees up if none are. */
export function limitLeft(kind: LimitKind, state = log.get(), now = Date.now()) {
  const used = recent(state[kind], now).sort((a, b) => a - b);
  const left = Math.max(0, DAILY_LIMITS[kind] - used.length);
  return { left, nextAt: left > 0 ? null : used[used.length - DAILY_LIMITS[kind]] + DAY_MS };
}

/** Counts one use. Throws if none are left (as the server will). */
export function spendLimit(kind: LimitKind) {
  const now = Date.now();
  if (limitLeft(kind, log.get(), now).left <= 0) throw new Error(`Daily ${kind} limit reached.`);
  log.update((current) => ({ ...current, [kind]: [...recent(current[kind], now), now] }));
}

/**
 * Live: re-checks when the next slot frees up, so a greyed button comes back
 * by itself. Before the page is running in the browser it reports nothing
 * used (the time, and what's saved, are only known there).
 */
export function useLimitLeft(kind: LimitKind) {
  const state = log.useValue();
  const owner = dataOwner.useValue();
  const hydrated = useHydrated() && owner !== "loading";
  const [, setTick] = useState(0);
  const result = hydrated ? limitLeft(kind, state) : { left: DAILY_LIMITS[kind], nextAt: null };
  useEffect(() => {
    if (result.nextAt === null) return;
    const timer = window.setTimeout(() => setTick((tick) => tick + 1), Math.min(result.nextAt - Date.now() + 50, 2 ** 31 - 1));
    return () => window.clearTimeout(timer);
  }, [result.nextAt]);
  return result;
}

/** ADMIN ONLY: forget today's uses (a signed-in player's are reset on the server by the admin bar). */
export function adminResetLimits() {
  log.set(EMPTY);
}
