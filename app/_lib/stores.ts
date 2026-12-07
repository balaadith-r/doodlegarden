import { useSyncExternalStore } from "react";

/**
 * A JSON value kept in this browser's localStorage and shared by every
 * component that reads it, including other open tabs. TEMPORARY home for game
 * data until there is a backend. If storage is unavailable (private mode,
 * blocked site data, quota) the value still works for this session; it just
 * does not survive a reload. `set` says whether it was saved, so a change
 * that matters (a new plant) can be refused instead of silently lost (TODO
 * 32), and every `set` tries storage again, so saving picks up once there's
 * room.
 *
 * `parse` receives whatever JSON was stored and must return a valid value, so
 * data saved by an older version of the app is upgraded as it is read; the
 * first read on each page load saves the upgraded form back. `serialize`
 * turns the value into what's stored, when that differs from what's used
 * (signature strokes are stored packed).
 */
export function createStoredJson<T>(key: string, empty: T, parse: (stored: unknown) => T, serialize: (value: T) => unknown = (value) => value) {
  const listeners = new Set<() => void>();
  let memory = empty;
  let storageWorks = true;
  // useSyncExternalStore needs the very same value back while nothing changed.
  let cache: { raw: string | null; value: T } = { raw: null, value: empty };
  let upgradeChecked = false;

  function get(): T {
    if (!storageWorks) return memory;
    let raw: string | null;
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      return memory;
    }
    if (raw === null) return memory;
    if (raw !== cache.raw) {
      let value = empty;
      try {
        value = parse(JSON.parse(raw));
      } catch {
        // Unreadable data: start empty rather than crash the page.
        upgradeChecked = true;
      }
      cache = { raw, value };
      if (!upgradeChecked) {
        upgradeChecked = true;
        // Saved by an older version: store the upgraded form, once.
        try {
          const upgraded = JSON.stringify(serialize(value));
          if (upgraded !== raw) {
            window.localStorage.setItem(key, upgraded);
            cache = { raw: upgraded, value };
          }
        } catch {
          // Still works from the old copy; it upgrades again next time.
        }
      }
    }
    return cache.value;
  }

  /** Shows the value, and saves it if it can: true if saved. */
  function set(value: T): boolean {
    memory = value;
    let saved = true;
    try {
      const raw = JSON.stringify(serialize(value));
      window.localStorage.setItem(key, raw);
      cache = { raw, value };
      storageWorks = true;
    } catch {
      // Keep going from memory, or the stale stored copy would win on read.
      storageWorks = false;
      saved = false;
    }
    listeners.forEach((listener) => listener());
    return saved;
  }

  function update(change: (current: T) => T): boolean {
    return set(change(get()));
  }

  function subscribe(listener: () => void) {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) listener();
    };
    listeners.add(listener);
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  function useValue() {
    return useSyncExternalStore(subscribe, get, () => empty);
  }

  return { get, set, update, useValue, subscribe };
}

/** A value shared between components for this page session only (not saved). */
export function createMemoryValue<T>(initial: T) {
  const listeners = new Set<() => void>();
  let value = initial;

  function get() {
    return value;
  }

  function set(next: T) {
    value = next;
    listeners.forEach((listener) => listener());
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function useValue() {
    return useSyncExternalStore(subscribe, get, () => initial);
  }

  return { get, set, useValue, subscribe };
}

const noSubscription = () => () => {};

/**
 * False during the server render and hydration, true after. Stored data only
 * exists in the browser, so pages use this to avoid flashing an "empty" state
 * before the real data is read.
 */
export function useHydrated() {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

/**
 * Whose game data the page shows: "loading" until it's known, "guest" (saved
 * in this browser), or a signed-in player's id (saved on the server).
 * account.ts sets it; nothing else should.
 */
export const dataOwner = createMemoryValue<"loading" | "guest" | { id: string }>("loading");

/**
 * The signed-in player's id, or null for a guest (or while loading). Taken
 * before a server call and checked again after it, so an answer that comes
 * back after signing out (or in as someone else) isn't stored as the new
 * owner's (TODO 86).
 */
export function playerId(): string | null {
  const owner = dataOwner.get();
  return typeof owner === "object" ? owner.id : null;
}

/**
 * Game data that a guest keeps in this browser and a signed-in player keeps
 * on the server. Reading gives whichever applies: the browser copy for a
 * guest, the player's (loaded from the server, see player-data.ts) once
 * signed in, and `empty` while either is still loading.
 *
 * `set` and `update` change what's shown: for a guest that's also what's
 * saved; for a player the caller saves it with a server action (the server
 * checks it, and its answer replaces this copy with `setPlayer`). Until a
 * player's copy has loaded they change nothing (see `isLoaded`).
 */
export function createPlayerStore<T>(local: ReturnType<typeof createStoredJson<T>>, empty: T) {
  const listeners = new Set<() => void>();
  let player: { id: string; value: T } | null = null;

  function owner() {
    const current = dataOwner.get();
    return current === "loading" ? null : current;
  }

  function isPlayer() {
    return typeof owner() === "object" && owner() !== null;
  }

  function get(): T {
    const current = owner();
    if (current === null) return empty;
    if (current === "guest") return local.get();
    return player?.id === current.id ? player.value : empty;
  }

  /**
   * Whether what's shown is the real data: always for a guest, and for a
   * player once theirs has loaded from the server (player-data.ts). Before
   * that, `get` gives the `empty` stand-in.
   */
  function isLoaded() {
    const current = owner();
    if (current === null) return false;
    return current === "guest" || player?.id === current.id;
  }

  /** The signed-in player's copy, as the server last sent it (or after a change the server will save). */
  function setPlayer(id: string, value: T) {
    player = { id, value };
    listeners.forEach((listener) => listener());
  }

  /**
   * True if the change took: for a guest, saved in this browser (false if
   * storage is full or blocked: it still shows until a reload); for a player,
   * shown (the caller saves it on the server).
   */
  function set(value: T): boolean {
    const current = owner();
    if (current === "guest") return local.set(value);
    // A player's copy only changes once it has loaded: a change made to the
    // empty stand-in would pass for all of their data (and a garden saved
    // from it would wipe the real one). The load brings the server's answer.
    if (current !== null && player?.id === current.id) {
      setPlayer(current.id, value);
      return true;
    }
    return false;
  }

  function update(change: (value: T) => T): boolean {
    return set(change(get()));
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    const stopOwner = dataOwner.subscribe(listener);
    const stopLocal = local.subscribe(listener);
    return () => {
      listeners.delete(listener);
      stopOwner();
      stopLocal();
    };
  }

  function useValue() {
    return useSyncExternalStore(subscribe, get, () => empty);
  }

  /** Live `isLoaded`: false on the server and until the owner's data is in. */
  function useLoaded() {
    return useSyncExternalStore(subscribe, isLoaded, () => false);
  }

  return { get, set, update, setPlayer, isPlayer, isLoaded, useValue, useLoaded, subscribe };
}
