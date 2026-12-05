import { useEffect, useState } from "react";
import { checkUsername, nameProblem, type NameCheck } from "./account";

// Asks whether a name is free once typing pauses, like the search boxes.
const CHECK_DELAY_MS = 300;

/**
 * The note under a username box: the rules first, as typed, then whether the
 * name is free once typing pauses. `current` is the player's own name, when
 * renaming.
 */
export function useNameCheck(name: string, current?: string): NameCheck | "checking" {
  const [result, setResult] = useState<{ name: string; check: NameCheck } | null>(null);
  const problem = nameProblem(name);
  const unchanged = current !== undefined && name === current;

  useEffect(() => {
    if (problem || unchanged) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const check = await checkUsername(name, current);
      if (!cancelled) setResult({ name, check });
    }, CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [name, current, problem, unchanged]);

  if (problem) return problem;
  if (unchanged) return "unchanged";
  return result?.name === name ? result.check : "checking";
}

/** What the note says. */
export function nameCheckText(check: NameCheck | "checking") {
  switch (check) {
    case "short":
      return "at least 3 letters";
    case "characters":
      return "letters, numbers and _ only";
    case "checking":
      return "checking...";
    case "taken":
      return "taken";
    case "available":
      return "available";
    default:
      return "";
  }
}
