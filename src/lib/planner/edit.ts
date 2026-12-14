import { cleanUrl } from "./materialize";
import type { Draft } from "./schema";
import type { Card, Option } from "../types";

/**
 * Editing a posted card reuses the draft editor. A card becomes a draft (just
 * its words), the person changes it, and the draft is laid back over the card
 * here. Ids are kept wherever an option or item is still there, so votes and
 * claims stay attached to the right thing.
 */

const tidy = (s: string, max: number) => s.trim().replace(/\s+/g, " ").slice(0, max);

/** Which kinds have something to change besides the title. All kinds can be retitled. */
export function toDraft(card: Card): Draft {
  const title = card.title;
  switch (card.kind) {
    case "poll":
      return { kind: "poll", title, options: card.options.map((o) => o.label), closesAt: null };
    case "when":
      return { kind: "when", title, slots: card.slots.map((o) => o.label), closesAt: null };
    case "wheel":
      return { kind: "wheel", title, source: "custom", names: card.names };
    case "rsvp":
      return { kind: "rsvp", title };
    case "countdown":
      return { kind: "countdown", title, at: new Date(card.at).toISOString(), label: card.label ?? null };
    case "bring":
      return { kind: "bring", title, items: card.items.map((i) => i.label) };
    case "todos":
      return { kind: "todos", title, items: card.items.map((i) => i.label) };
    case "itinerary":
      return { kind: "itinerary", title, stops: card.stops.map((s) => ({ time: s.time, label: s.label })) };
    case "split":
      return { kind: "split", title, expenses: [] };
    case "note":
      return { kind: "note", title, body: card.body };
    case "question":
      return { kind: "question", title };
    case "checkin":
      return { kind: "checkin", title, days: card.days };
    case "photos":
      return { kind: "photos", title, prompt: card.prompt ?? null };
    case "place":
      return { kind: "place", title, address: card.address, note: card.note ?? null };
    case "link":
      return { kind: "link", title, url: card.url, note: card.note ?? null };
    case "rides":
      return { kind: "rides", title };
    case "chipin":
      return { kind: "chipin", title, goal: card.goalCents / 100 };
    case "bill":
      return {
        kind: "bill",
        title,
        items: card.items.map((i) => ({ label: i.label, amount: i.cents / 100 })),
        extra: card.extraCents / 100,
        paidBy: null,
        place: card.place ?? null,
      };
  }
}

/**
 * Match new labels to old entries. A label that is still there keeps its id.
 * Otherwise an entry in the same position that was renamed keeps its id. The
 * rest are new.
 */
function relabel<T extends { id: string; label: string }>(
  before: T[],
  labels: string[],
  max: number,
  maxLen: number,
  newId: () => string,
): { id: string; label: string }[] {
  const seen = new Set<string>();
  const wanted: string[] = [];
  for (const raw of labels) {
    const label = tidy(raw, maxLen);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    wanted.push(label);
    if (wanted.length >= max) break;
  }
  const used = new Set<string>();
  const byLabel = new Map(before.map((b) => [b.label.toLowerCase(), b]));
  return wanted.map((label, i) => {
    const same = byLabel.get(label.toLowerCase());
    if (same && !used.has(same.id)) {
      used.add(same.id);
      return { id: same.id, label };
    }
    const renamed = before[i];
    if (renamed && !used.has(renamed.id) && !seen.has(renamed.label.toLowerCase())) {
      used.add(renamed.id);
      return { id: renamed.id, label };
    }
    return { id: newId(), label };
  });
}

/** The card as it should read after the edit, or null if the draft is a different kind. */
export function applyDraft(card: Card, draft: Draft, newId: () => string): Card | null {
  const title = tidy(draft.title, 100);
  if (!title || card.kind !== draft.kind) return null;

  switch (card.kind) {
    case "poll":
      if (draft.kind !== "poll") return null;
      return { ...card, title, options: relabel<Option>(card.options, draft.options, 8, 60, newId) };
    case "when":
      if (draft.kind !== "when") return null;
      return { ...card, title, slots: relabel<Option>(card.slots, draft.slots, 8, 60, newId) };
    case "wheel":
      if (draft.kind !== "wheel") return null;
      return { ...card, title, names: [...new Set(draft.names.map((n) => tidy(n, 24)).filter(Boolean))].slice(0, 12) };
    case "countdown": {
      if (draft.kind !== "countdown") return null;
      const at = Date.parse(draft.at);
      return { ...card, title, at: Number.isFinite(at) ? at : card.at, label: draft.label ? tidy(draft.label, 40) : undefined };
    }
    case "bring":
      if (draft.kind !== "bring") return null;
      return { ...card, title, items: relabel(card.items, draft.items, 30, 60, newId) };
    case "todos":
      if (draft.kind !== "todos") return null;
      return {
        ...card,
        title,
        items: relabel(card.items, draft.items, 30, 80, newId).map((i) => ({ ...i, done: false })),
      };
    case "itinerary":
      if (draft.kind !== "itinerary") return null;
      return {
        ...card,
        title,
        stops: draft.stops
          .filter((s) => s.label.trim())
          .slice(0, 12)
          .map((s, i) => ({ id: card.stops[i]?.id ?? newId(), time: tidy(s.time, 20), label: tidy(s.label, 80) })),
      };
    case "note":
      if (draft.kind !== "note") return null;
      return { ...card, title, body: tidy(draft.body, 400) };
    case "checkin":
      if (draft.kind !== "checkin") return null;
      return { ...card, title, days: Math.round(draft.days) };
    case "photos":
      if (draft.kind !== "photos") return null;
      // What people added stays where it is. An edit only carries the wording.
      return { ...card, title, prompt: draft.prompt ? tidy(draft.prompt, 80) : undefined, photos: [] };
    case "place":
      if (draft.kind !== "place") return null;
      return { ...card, title, address: tidy(draft.address, 160), note: draft.note ? tidy(draft.note, 200) || undefined : undefined };
    case "link": {
      if (draft.kind !== "link") return null;
      const url = cleanUrl(draft.url);
      return url ? { ...card, title, url, note: draft.note ? tidy(draft.note, 200) || undefined : undefined } : null;
    }
    case "chipin":
      if (draft.kind !== "chipin") return null;
      return { ...card, title, goalCents: Math.round(draft.goal * 100), pledges: {} };
    case "rides":
      return { ...card, title, rides: [] };
    case "bill": {
      if (draft.kind !== "bill") return null;
      const lines = draft.items.filter((i) => i.label.trim() && Number.isFinite(i.amount) && i.amount >= 0).slice(0, 60);
      if (lines.length === 0) return null;
      // Items keep their ids by position, so what people tapped stays with them. The server keeps the claims.
      return {
        ...card,
        title,
        items: lines.map((i, n) => ({ id: card.items[n]?.id ?? newId(), label: tidy(i.label, 80), cents: Math.round(i.amount * 100), by: [] })),
        extraCents: Math.max(0, Math.round((Number.isFinite(draft.extra) ? draft.extra : 0) * 100)),
        place: draft.place ? tidy(draft.place, 120) || undefined : undefined,
      };
    }
    case "rsvp":
    case "question":
    case "split":
      return { ...card, title };
  }
}
