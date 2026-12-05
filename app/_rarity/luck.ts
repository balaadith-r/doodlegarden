import { createStoredJson } from "../_lib/stores";
import { isRarity, type Rarity } from "./rarity";

/**
 * The player's luck between rolls: the pity counter and lucky pick points.
 *
 * - Pity: rolls in a row without Legendary or better. The PITY_AT-th such
 *   roll is guaranteed Legendary or better, then it starts again.
 * - Lucky picks ("Abysmal luck"): every Abysmal kept earns a point;
 *   ABYSMALS_PER_PICK points make one lucky pick. The reveal offers it before
 *   SPIN: Use turns that plant's roll into the best of three (three
 *   pointers), Save keeps it for a later plant. Saved picks stack. A lucky
 *   pick is one roll for pity, like any other.
 *
 * TEMPORARY: kept in this browser like the rest of the pretend server. With
 * the backend (TODO 16) these counters live on the server, next to the roll,
 * so they can't be edited.
 */
export const PITY_AT = 25;
export const ABYSMALS_PER_PICK = 3;

export type Counters = {
  /** Rolls since the last Legendary or better. */
  sincePity: number;
  /** Abysmals kept and not yet spent on lucky picks. */
  abysmals: number;
};

export type Luck = Counters & {
  /**
   * The latest roll, until it's revealed: which plant, its tier, and the
   * counters from just before it. A lucky pick re-rolls from there, and the
   * reveal shows the counters from before (so the pop-up can't give away
   * that this roll was an Abysmal).
   */
  lastRoll?: { plantId: string; rarity: Rarity; before: Counters; lucky: boolean };
};

const EMPTY: Luck = { sincePity: 0, abysmals: 0 };

function parseLuck(stored: unknown): Luck {
  if (typeof stored !== "object" || stored === null) return EMPTY;
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);
  const counters = (value: unknown): Counters => {
    const { sincePity, abysmals } = (typeof value === "object" && value !== null ? value : {}) as Partial<Counters>;
    return { sincePity: Math.min(count(sincePity), PITY_AT - 1), abysmals: count(abysmals) };
  };
  const { lastRoll } = stored as Partial<Luck>;
  const last =
    typeof lastRoll === "object" && lastRoll !== null && typeof lastRoll.plantId === "string" && isRarity(lastRoll.rarity)
      ? { plantId: lastRoll.plantId, rarity: lastRoll.rarity, before: counters(lastRoll.before), lucky: lastRoll.lucky === true }
      : undefined;
  return { ...counters(stored), ...(last ? { lastRoll: last } : {}) };
}

export const luck = createStoredJson<Luck>("rarity:luck", EMPTY, parseLuck);

/**
 * The counters to show on a plant's reveal: from before its roll while it's
 * the latest one (minus the pick, if one was used on it), so nothing gives
 * the result away before the pointer lands.
 */
export function countersBefore(state: Luck, plantId: string): Counters {
  const last = state.lastRoll;
  if (!last || last.plantId !== plantId) return state;
  return { ...last.before, abysmals: last.before.abysmals - (last.lucky ? ABYSMALS_PER_PICK : 0) };
}

/** Lucky picks ready to use, and progress towards the next one (0 to ABYSMALS_PER_PICK - 1). */
export function luckyPicks(state: Counters) {
  return { ready: Math.floor(state.abysmals / ABYSMALS_PER_PICK), progress: state.abysmals % ABYSMALS_PER_PICK };
}

export function useLuck() {
  return luck.useValue();
}
