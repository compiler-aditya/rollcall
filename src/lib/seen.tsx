"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { changesSince, demoYesterday, snapshot, type Change } from "./catchup";
import { HOUR } from "./time";
import type { Group, MemberId } from "./types";

/**
 * Remembers the board as you last saw it, so "what did I miss?" has something
 * to compare with. The snapshot is taken when you leave (the page is hidden or
 * closed) and kept in this browser only. The demo starts with a "yesterday"
 * so a first visit has something to catch up on.
 */

interface Seen {
  /** The board as you last saw it, or null on your first visit. */
  before: Group | null;
  /** When that was. */
  at: number | null;
  /** What other people did since. */
  changes: Change[];
  /** Hide the "since you were here" banner for this visit. */
  dismissed: boolean;
  dismiss: () => void;
}

const SeenContext = createContext<Seen>({ before: null, at: null, changes: [], dismissed: true, dismiss: () => {} });

export const useSeen = () => useContext(SeenContext);

const keyFor = (id: string) => `rollcall:seen:${id}`;

function load(group: Group, now: number): { before: Group; at: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = JSON.parse(window.localStorage.getItem(keyFor(group.id)) ?? "null") as { at?: number; group?: Group } | null;
    if (saved?.group?.cards && typeof saved.at === "number") return { before: saved.group, at: saved.at };
  } catch {
    // A broken snapshot is the same as none.
  }
  return group.demo ? { before: demoYesterday(group), at: now - 20 * HOUR } : null;
}

/** Remount with `key={group.id}` so each group has its own memory. */
export function SeenProvider({ group, me, now, children }: { group: Group; me: MemberId; now: number; children: ReactNode }) {
  const [base] = useState(() => load(group, now));
  const [dismissed, setDismissed] = useState(false);
  const latest = useRef(group);
  useEffect(() => {
    latest.current = group;
  }, [group]);

  useEffect(() => {
    const save = () => {
      try {
        window.localStorage.setItem(keyFor(latest.current.id), JSON.stringify({ at: Date.now(), group: snapshot(latest.current) }));
      } catch {
        // Storage is full or off: catching up just won't remember.
      }
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") save();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
    };
  }, []);

  const changes = useMemo(() => (base ? changesSince(base.before, group, me) : []), [base, group, me]);
  const dismiss = useCallback(() => setDismissed(true), []);
  const value = useMemo<Seen>(
    () => ({ before: base?.before ?? null, at: base?.at ?? null, changes, dismissed, dismiss }),
    [base, changes, dismissed, dismiss],
  );
  return <SeenContext.Provider value={value}>{children}</SeenContext.Provider>;
}
