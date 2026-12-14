import { useSyncExternalStore } from "react";
import { GROUP_ID } from "./wire";

/**
 * What this browser remembers about shared groups. There are no accounts, so
 * this is all there is: which groups you opened, the secret key that makes you
 * "you" in each one, and the name you last used.
 */

export interface SavedGroup {
  id: string;
  name: string;
  emoji: string;
  /** When it was last opened here. */
  at: number;
}

interface Seat {
  key: string;
  /** Set when you start a group, so you join it under this name without being asked. */
  joinAs?: string;
}

const GROUPS = "rollcall:groups";
const NAME = "rollcall:name";
const DEMO = "rollcall:demo";
const CHANGED = "rollcall:groups-changed";
const seatKey = (id: string) => `rollcall:seat:${id}`;

export const groupHref = (id: string) => `/g#${id}`;

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is full or blocked. Nothing is remembered, but the group still works.
  }
}

function randomKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Your secret key for one group, made the first time you open it. */
export function seatFor(id: string): Seat {
  const saved = read<Seat>(seatKey(id));
  if (saved && /^[0-9a-f]{48}$/.test(saved.key)) return saved;
  const seat: Seat = { key: randomKey() };
  write(seatKey(id), seat);
  return seat;
}

export function setJoinAs(id: string, name: string | undefined): void {
  write(seatKey(id), { ...seatFor(id), joinAs: name });
}

export function savedName(): string {
  return read<string>(NAME) ?? "";
}

export function saveName(name: string): void {
  write(NAME, name);
}

function list(): SavedGroup[] {
  const all = read<SavedGroup[]>(GROUPS);
  return Array.isArray(all) ? all.filter((g) => g && GROUP_ID.test(g.id)) : [];
}

export function rememberGroup(group: Omit<SavedGroup, "at">): void {
  const rest = list().filter((g) => g.id !== group.id);
  write(GROUPS, [{ ...group, at: Date.now() }, ...rest].slice(0, 30));
  window.dispatchEvent(new Event(CHANGED));
}

export function forgetGroup(id: string): void {
  write(GROUPS, list().filter((g) => g.id !== id));
  try {
    window.localStorage.removeItem(seatKey(id));
  } catch {
    // Nothing to remove.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Looking at the demo on purpose stops the front page sending you to your own group. */
export function setViewingDemo(on: boolean): void {
  try {
    if (on) window.sessionStorage.setItem(DEMO, "1");
    else window.sessionStorage.removeItem(DEMO);
  } catch {
    // Private mode. The front page falls back to its default.
  }
}

function viewingDemo(): boolean {
  try {
    return window.sessionStorage.getItem(DEMO) === "1";
  } catch {
    return false;
  }
}

function subscribe(notify: () => void): () => void {
  window.addEventListener("storage", notify);
  window.addEventListener(CHANGED, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(CHANGED, notify);
  };
}

const NONE: SavedGroup[] = [];
let cache: { raw: string | null; value: SavedGroup[] } = { raw: null, value: NONE };

/** The same array comes back until storage changes, as useSyncExternalStore needs. */
function snapshot(): SavedGroup[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(GROUPS);
  } catch {
    raw = null;
  }
  if (raw !== cache.raw) cache = { raw, value: raw ? list() : NONE };
  return cache.value;
}

/** The shared groups this browser has opened, most recent first. */
export function useSavedGroups(): SavedGroup[] {
  return useSyncExternalStore(subscribe, snapshot, () => NONE);
}

/** Where the front page should send this browser: its latest group, unless it asked for the demo. */
export function useHomeTarget(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => {
      const latest = snapshot()[0];
      return latest && !viewingDemo() ? groupHref(latest.id) : null;
    },
    () => null,
  );
}

function subscribeHash(notify: () => void): () => void {
  window.addEventListener("hashchange", notify);
  window.addEventListener("popstate", notify);
  return () => {
    window.removeEventListener("hashchange", notify);
    window.removeEventListener("popstate", notify);
  };
}

/**
 * The group id from the link. It sits after the "#", which browsers never
 * send to a web server, so the secret stays out of server logs.
 * `undefined` until the page is running in the browser.
 */
export function useGroupIdFromLink(): string | null | undefined {
  return useSyncExternalStore(
    subscribeHash,
    () => {
      const id = window.location.hash.slice(1);
      return GROUP_ID.test(id) ? id : null;
    },
    () => undefined,
  );
}
