import { hasInk } from "../_drawing/drawing";
import { unpackStrokes } from "../_drawing/packed";

/**
 * Account rules, shared by the browser (to warn as the player types) and the
 * server (which has the final say). The database checks the same limits
 * (supabase/migrations/0001_profiles.sql).
 */
export const NAME_CHANGES = 2;
export const PIN_SLOTS = 3;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
/** A packed signature longer than this isn't a real signature. */
export const SIGNATURE_MAX = 40000;

export type NameCheck = "empty" | "short" | "characters" | "taken" | "available" | "unchanged";

/** Names no player can have. */
export const RESERVED_NAMES = ["admin", "doodlegarden"];

/** The rules a username has to meet, checked as it's typed (before asking whether it's free). */
export function nameProblem(name: string): NameCheck | null {
  if (!name) return "empty";
  if (!/^[A-Za-z0-9_]*$/.test(name)) return "characters";
  if (name.length < USERNAME_MIN) return "short";
  if (name.length > USERNAME_MAX) return "characters";
  return null;
}

/** A packed signature that unpacks and has ink on it. */
export function isValidSignature(packed: unknown): packed is string {
  if (typeof packed !== "string" || packed.length < 2 || packed.length > SIGNATURE_MAX) return false;
  const strokes = unpackStrokes(packed);
  return strokes !== null && hasInk(strokes);
}

/** A pinned slot: a plant id, or null. */
export function isValidPin(pin: unknown): pin is string | null {
  return pin === null || (typeof pin === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(pin));
}
