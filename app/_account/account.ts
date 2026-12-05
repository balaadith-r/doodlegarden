import { useMemo } from "react";
import type { Stroke } from "../_drawing/drawing";
import { createMemoryValue, createStoredJson } from "../_lib/stores";
import { adminNursery } from "../_nursery/nursery";
import { parseStrokes, signatureUrl, storeStrokes } from "./signature";

/**
 * The player's account, for the Me page.
 *
 * PRETEND, until there is a backend (TODO 16): "Continue with Google" doesn't
 * reach Google. The account lives in this browser, signing out only marks it
 * signed out, and signing back in finds the same account again (as a
 * returning Google user would). Plants are shared by the signed-in and
 * signed-out player for now. Everything goes through this file and is shaped
 * like a server's answers (async calls that can fail), so swapping in
 * Supabase should only change this file.
 */
export type Account = {
  username: string;
  /** Strokes in the signature box's units (signature.ts). Required: donating needs a signature. */
  signature: Stroke[];
  /** Shown in settings. A placeholder until Google sign-in is real. */
  email: string;
  createdAt: number;
  /** Two name changes, ever. Signature changes are free. */
  nameChangesLeft: number;
  /** The three pinned slots on the profile: an original plant's id, or null for an empty slot. */
  pinned: (string | null)[];
};

type AccountState = { account: Account | null; signedIn: boolean };

export const NAME_CHANGES = 2;
export const PIN_SLOTS = 3;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
const PLACEHOLDER_EMAIL = "example@gmail.com";
const PRETEND_SERVER_MS = 350;

function parseAccount(stored: unknown): AccountState {
  const empty: AccountState = { account: null, signedIn: false };
  if (typeof stored !== "object" || stored === null) return empty;
  const { account, signedIn } = stored as { account?: Record<string, unknown>; signedIn?: unknown };
  if (typeof account !== "object" || account === null || typeof account.username !== "string") return empty;
  const pinned = Array.isArray(account.pinned) ? account.pinned : [];
  return {
    signedIn: signedIn === true,
    account: {
      username: account.username,
      signature: parseStrokes(account.signature),
      email: typeof account.email === "string" ? account.email : PLACEHOLDER_EMAIL,
      createdAt: typeof account.createdAt === "number" ? account.createdAt : Date.now(),
      nameChangesLeft: typeof account.nameChangesLeft === "number" ? Math.max(0, Math.min(NAME_CHANGES, account.nameChangesLeft)) : NAME_CHANGES,
      pinned: Array.from({ length: PIN_SLOTS }, (_, slot) => (typeof pinned[slot] === "string" ? (pinned[slot] as string) : null)),
    },
  };
}

// The signature is stored packed, like plant drawings.
const store = createStoredJson<AccountState>("me:account", { account: null, signedIn: false }, parseAccount, (state) =>
  state.account ? { ...state, account: { ...state.account, signature: storeStrokes(state.account.signature) } } : state,
);

function pretendServer() {
  return new Promise((resolve) => window.setTimeout(resolve, PRETEND_SERVER_MS));
}

/** The whole state: whether there's an account in this browser, and whether it's signed in. */
export const useAccountState = store.useValue;

/** The signed-in account, or null for a guest. */
export function useAccount() {
  const { account, signedIn } = store.useValue();
  return signedIn ? account : null;
}

/** The signed-in player's signature, ready for an <img>, or null. Cards show it on the player's own plants. */
export function useOwnSignatureUrl() {
  const account = useAccount();
  const signature = account?.signature;
  return useMemo(() => (signature && signature.length > 0 ? signatureUrl(signature) : null), [signature]);
}

/**
 * Continue with Google. Pretend: there is no Google yet. With an account
 * already in this browser it signs straight back in ("signed-in"); otherwise
 * the player goes on to pick a username and sign ("new").
 */
export async function continueWithGoogle(): Promise<"signed-in" | "new"> {
  await pretendServer();
  const { account } = store.get();
  if (!account) return "new";
  store.set({ account, signedIn: true });
  return "signed-in";
}

export type NameCheck = "empty" | "short" | "characters" | "taken" | "available" | "unchanged";

/** The rules a username has to meet, checked as it's typed (before asking whether it's free). */
export function nameProblem(name: string): NameCheck | null {
  if (!name) return "empty";
  if (!/^[A-Za-z0-9_]*$/.test(name)) return "characters";
  if (name.length < USERNAME_MIN) return "short";
  return null;
}

// Pretend: names "other players" already have. The real check asks the server.
const RESERVED = ["admin", "doodlegarden", "sam", "wendy"];

/** Whether a username is free. `current` is the player's own name, which is never "taken" for them. */
export async function checkUsername(name: string, current?: string): Promise<NameCheck> {
  const problem = nameProblem(name);
  if (problem) return problem;
  if (current !== undefined && name === current) return "unchanged";
  await pretendServer();
  const key = name.toLowerCase();
  if (current !== undefined && key === current.toLowerCase()) return "available";
  const artists = adminNursery.get().flatMap((listing) => (listing.artist ? [listing.artist.toLowerCase()] : []));
  return RESERVED.includes(key) || artists.includes(key) ? "taken" : "available";
}

/** Makes the account (after Continue with Google) and signs in. */
export async function createAccount(username: string, signature: Stroke[]): Promise<Account> {
  if ((await checkUsername(username)) !== "available") throw new Error("That username can't be used.");
  const account: Account = {
    username,
    signature,
    email: PLACEHOLDER_EMAIL,
    createdAt: Date.now(),
    nameChangesLeft: NAME_CHANGES,
    pinned: Array.from({ length: PIN_SLOTS }, () => null),
  };
  store.set({ account, signedIn: true });
  return account;
}

/**
 * Saves the edit pop-up. A new name uses up one of the two changes (only if
 * it's really different); a new signature is free and shows on every plant
 * the player made, old ones too.
 */
export async function updateProfile(change: { username?: string; signature?: Stroke[] }): Promise<Account> {
  const { account } = store.get();
  if (!account) throw new Error("Not signed in.");
  let { username, nameChangesLeft } = account;
  if (change.username !== undefined && change.username !== account.username) {
    if (nameChangesLeft <= 0) throw new Error("No name changes left.");
    const check = await checkUsername(change.username, account.username);
    if (check !== "available") throw new Error("That username can't be used.");
    username = change.username;
    nameChangesLeft -= 1;
  } else {
    await pretendServer();
  }
  const updated: Account = { ...account, username, nameChangesLeft, signature: change.signature ?? account.signature };
  store.set({ account: updated, signedIn: true });
  return updated;
}

/** Puts a plant in a pinned slot on the profile, or empties it (null). A plant is only ever in one slot. */
export function setPinned(slot: number, plantId: string | null) {
  store.update((state) => {
    if (!state.account || slot < 0 || slot >= PIN_SLOTS) return state;
    const pinned = state.account.pinned.map((id, index) => (index === slot ? plantId : id === plantId ? null : id));
    return { ...state, account: { ...state.account, pinned } };
  });
}

/** Sign out: back to the guest's sign-up page. The account stays in this browser for signing back in. */
export function signOut() {
  store.update((state) => ({ ...state, signedIn: false }));
}

/** ADMIN ONLY (see app/_admin/admin.ts): forgets the pretend account, to try account creation again. */
export function adminForgetAccount() {
  store.set({ account: null, signedIn: false });
}

/** The slot the pin picker fills (set by the profile's + or Replace, read by /me/pin). */
export const pinSlot = createMemoryValue<number | null>(null);
