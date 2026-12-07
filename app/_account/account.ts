import { useMemo, useSyncExternalStore } from "react";
import type { Stroke } from "../_drawing/drawing";
import { saveGardenNow } from "../_garden/layout";
import { loadPlayerData, waitToRetry } from "../_lib/player-data";
import { createMemoryValue, dataOwner } from "../_lib/stores";
import { supabaseBrowser } from "../_lib/supabase/browser";
import { adminDeleteProfile, createProfile, savePins, updateProfile as saveProfile, type ActionResult, type ProfileRow } from "./account-actions";
import { nameProblem, NAME_CHANGES, PIN_SLOTS, RESERVED_NAMES, USERNAME_MAX, USERNAME_MIN, type NameCheck } from "./account-rules";
import { parseStrokes, signatureUrl, storeStrokes } from "./signature";

export { NAME_CHANGES, PIN_SLOTS, USERNAME_MAX, USERNAME_MIN, nameProblem, type NameCheck };

/**
 * The player's account, for the Me page and everything that needs one.
 *
 * Sign-in is Google, through Supabase. The session lives in cookies (shared
 * with the server). The profile (name, signature, pins) is a row in the
 * `profiles` table: anyone can read it, but only the server writes it
 * (account-actions.ts), after checking the rules.
 *
 * Everything here runs in the browser, so pages stay static and cost nothing
 * to serve; the account loads once the page is open.
 */
export type Account = {
  username: string;
  /** Strokes in the signature box's units (signature.ts). Required: donating needs a signature. */
  signature: Stroke[];
  /** The Google account's email, shown in settings. */
  email: string;
  createdAt: number;
  /** Two name changes, ever. Signature changes are free. */
  nameChangesLeft: number;
  /** The three pinned slots on the profile: an original plant's id, or null for an empty slot. */
  pinned: (string | null)[];
};

/**
 * - loading: not known yet (the page just opened).
 * - guest: not signed in.
 * - new: signed in with Google, but no profile yet (Fill in some details).
 * - ready: signed in with a profile.
 */
export type AccountState =
  | { status: "loading" }
  | { status: "guest" }
  | { status: "new"; email: string }
  | { status: "ready"; account: Account };

const LOADING: AccountState = { status: "loading" };
let state: AccountState = LOADING;
const listeners = new Set<() => void>();
let started = false;

/** The signed-in player's id, once their profile is loaded. */
let playerId: string | null = null;

function setState(next: AccountState) {
  state = next;
  // Whose game the page shows: a player with a profile plays from the server;
  // anyone else (signed out, or still filling in details) plays as a guest.
  const owner = next.status === "loading" ? "loading" : next.status === "ready" && playerId ? { id: playerId } : "guest";
  const current = dataOwner.get();
  const same = typeof owner === "object" && typeof current === "object" ? owner.id === current.id : owner === current;
  if (!same) {
    dataOwner.set(owner);
    if (typeof owner === "object") void loadPlayerData(owner.id);
  }
  listeners.forEach((listener) => listener());
}

function toAccount(row: ProfileRow, email: string): Account {
  return {
    username: row.username,
    signature: parseStrokes(row.signature),
    email,
    createdAt: Date.parse(row.created_at),
    nameChangesLeft: row.name_changes_left,
    pinned: Array.from({ length: PIN_SLOTS }, (_, slot) => row.pinned[slot] ?? null),
  };
}

let loadingFor: string | null = null;
/** Counts profile loads, so only the latest one shows its answer or keeps trying. */
let latestProfileLoad = 0;

/**
 * Looks up the signed-in player's profile (or none: a new player). If it
 * can't be read, the page stays "loading" and tries again (1 s, 2 s, 4 s… up
 * to 30 s, sooner when back online) until it can (TODO 87). Showing them as a
 * guest instead would put the plants they make into the guest's game, which
 * never carries over; showing "new" would offer to make a second profile.
 */
async function loadProfile(userId: string, email: string) {
  const run = ++latestProfileLoad;
  loadingFor = userId;
  // Not the latest load any more, or signed out (or in as someone else) meanwhile.
  const wanted = () => run === latestProfileLoad && loadingFor === userId;
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await supabaseBrowser()
      .from("profiles")
      .select("id, username, signature, name_changes_left, pinned, created_at")
      .eq("id", userId)
      .maybeSingle<ProfileRow>()
      .then(
        (answer) => answer,
        () => ({ data: null, error: true }),
      );
    if (!wanted()) return;
    if (!error) {
      playerId = userId;
      setState(data ? { status: "ready", account: toAccount(data, email) } : { status: "new", email });
      return;
    }
    // This player, already shown (a repeat sign-in event, say), stays as they
    // are; anyone else shown (a guest, another player) makes way.
    if (state.status !== "loading" && !(state.status === "ready" && playerId === userId)) {
      playerId = null;
      setState(LOADING);
    }
    await waitToRetry(attempt);
    if (!wanted()) return;
  }
}

/** Starts following the session, once per page, in the browser. */
function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  supabaseBrowser().auth.onAuthStateChange((event, session) => {
    // Token refreshes don't change who's signed in.
    if (event === "TOKEN_REFRESHED") return;
    const user = session?.user;
    if (!user) {
      loadingFor = null;
      playerId = null;
      setState({ status: "guest" });
      return;
    }
    // Same player, already loaded (another tab signing in, say): nothing to do.
    if (state.status === "ready" && loadingFor === user.id) return;
    // Supabase asks that nothing await inside this callback.
    window.setTimeout(() => void loadProfile(user.id, user.email ?? ""), 0);
  });
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The whole state: loading, guest, new (needs details) or ready. */
export function useAccountState() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => LOADING,
  );
}

/** The signed-in account, or null for a guest (and while loading). */
export function useAccount() {
  const current = useAccountState();
  return current.status === "ready" ? current.account : null;
}

/** False until it's known whether the player is signed in. */
export function useAccountKnown() {
  return useAccountState().status !== "loading";
}

/** The signed-in player's signature, ready for an <img>, or null. Cards show it on the player's own plants. */
export function useOwnSignatureUrl() {
  const account = useAccount();
  const signature = account?.signature;
  return useMemo(() => (signature && signature.length > 0 ? signatureUrl(signature) : null), [signature]);
}

/**
 * Continue with Google: leaves for Google's sign-in, which comes back to
 * /auth/callback and then the Me page (the profile, or Fill in some details).
 * Only returns if it couldn't start.
 */
export async function continueWithGoogle() {
  const { error } = await supabaseBrowser().auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/auth/callback?next=/me` },
  });
  if (error) throw error;
}

/** Makes sure the session cookie is fresh before asking the server (it refreshes an expired one). */
async function freshSession() {
  await supabaseBrowser().auth.getSession();
}

function applied(result: ActionResult): Account {
  if (!result.ok) throw new Error(result.reason);
  const email = state.status === "ready" ? state.account.email : state.status === "new" ? state.email : "";
  const account = toAccount(result.profile, email);
  setState({ status: "ready", account });
  return account;
}

/** Whether a username is free. `current` is the player's own name, which is never "taken" for them. */
export async function checkUsername(name: string, current?: string): Promise<NameCheck> {
  const problem = nameProblem(name);
  if (problem) return problem;
  if (current !== undefined && name === current) return "unchanged";
  const key = name.toLowerCase();
  if (current !== undefined && key === current.toLowerCase()) return "available";
  if (RESERVED_NAMES.includes(key)) return "taken";
  const { data, error } = await supabaseBrowser().from("profiles").select("id").eq("username_key", key).maybeSingle();
  // Can't check right now: let the server decide when it's saved.
  if (error) return "available";
  return data ? "taken" : "available";
}

/** Makes the account (after Continue with Google). */
export async function createAccount(username: string, signature: Stroke[]): Promise<Account> {
  await freshSession();
  return applied(await createProfile(username, storeStrokes(signature)));
}

/**
 * Saves the edit pop-up. A new name uses up one of the two changes (only if
 * it's really different); a new signature is free and shows on every plant
 * the player made, old ones too.
 */
export async function updateProfile(change: { username?: string; signature?: Stroke[] }): Promise<Account> {
  await freshSession();
  return applied(await saveProfile({ username: change.username, signature: change.signature ? storeStrokes(change.signature) : undefined }));
}

/**
 * Puts a plant in a pinned slot on the profile, or empties it (null). A plant
 * is only ever in one slot. Shows straight away; if saving fails, it goes back.
 */
export function setPinned(slot: number, plantId: string | null) {
  if (state.status !== "ready" || slot < 0 || slot >= PIN_SLOTS) return;
  const before = state.account;
  const pinned = before.pinned.map((id, index) => (index === slot ? plantId : id === plantId ? null : id));
  setState({ status: "ready", account: { ...before, pinned } });
  void (async () => {
    await freshSession();
    const result = await savePins(pinned).catch(() => null);
    if (!result?.ok && state.status === "ready" && state.account.pinned === pinned) setState({ status: "ready", account: before });
  })();
}

/** Sign out: back to the guest's Sign up / Login page. */
export async function signOut() {
  // A garden change still waiting to be saved goes first: once signed out, it can't be (TODO 85).
  await saveGardenNow();
  await supabaseBrowser().auth.signOut();
  setState({ status: "guest" });
}

/** ADMIN ONLY (see app/_admin/admin.ts): deletes your profile, to try account creation again. */
export async function adminForgetAccount() {
  await freshSession();
  const { ok } = await adminDeleteProfile();
  if (ok && state.status === "ready") setState({ status: "new", email: state.account.email });
}

/** The slot the pin picker fills (set by the profile's + or Replace, read by /me/pin). */
export const pinSlot = createMemoryValue<number | null>(null);
