import { createPlayerStore, createStoredJson } from "../_lib/stores";
import { isRarity } from "./rarity";
import { ABYSMALS_PER_PICK, parseCounters, PITY_AT, type Counters, type LastRoll } from "./roll";

export { ABYSMALS_PER_PICK, PITY_AT, type Counters };

/**
 * The player's luck between rolls: the pity counter and lucky pick points
 * (how they work: roll.ts). A guest's is kept in this browser; a signed-in
 * player's lives on the server next to the roll, so it can't be edited (this
 * copy is only for showing it, see player-data.ts).
 */
export type Luck = Counters & { lastRoll?: LastRoll };

const EMPTY: Luck = { sincePity: 0, abysmals: 0 };

export function parseLuck(stored: unknown): Luck {
  if (typeof stored !== "object" || stored === null) return EMPTY;
  const { lastRoll } = stored as Partial<Luck>;
  const last =
    typeof lastRoll === "object" && lastRoll !== null && typeof lastRoll.plantId === "string" && isRarity(lastRoll.rarity)
      ? { plantId: lastRoll.plantId, rarity: lastRoll.rarity, before: parseCounters(lastRoll.before), lucky: lastRoll.lucky === true }
      : undefined;
  return { ...parseCounters(stored), ...(last ? { lastRoll: last } : {}) };
}

export const luck = createPlayerStore(createStoredJson<Luck>("rarity:luck", EMPTY, parseLuck), EMPTY);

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
