import { money } from "./money";
import { isClosed, pollLeaders } from "./selectors";
import type { Card, Group, MemberId } from "./types";

/**
 * "What did I miss?" The board keeps no history of who did what, so catching
 * up compares two snapshots: the board as you last saw it, and the board now.
 * Only what other people did is listed: you know what you did.
 */

export interface Change {
  /** Who did it. Missing for things nobody in particular did (a poll closing). */
  who?: MemberId;
  /** The card it happened on, so the view can open it. */
  cardId?: string;
  /** One short line, with the person's name left out: the view puts it in front. */
  text: string;
}

const MAX = 40;

function cardChanges(before: Card, after: Card, me: MemberId, currency: string | undefined): Change[] {
  const out: Change[] = [];
  const on = (cardId: string) => ({ cardId });
  const add = (who: MemberId | undefined, text: string) => {
    if (who !== me) out.push({ who, text, ...on(after.id) });
  };
  const title = after.title.replace(/\?$/, "");

  switch (after.kind) {
    case "poll": {
      if (before.kind !== "poll") break;
      for (const [who, optionId] of Object.entries(after.votes)) {
        if (before.votes[who] === optionId) continue;
        const label = after.options.find((o) => o.id === optionId)?.label;
        if (label) add(who, `voted ${label} on ${title}`);
      }
      if (isClosed(after) && !isClosed(before)) {
        const winner = after.options.find((o) => o.id === after.winnerId)?.label ?? pollLeaders(after)[0]?.label;
        out.push({ text: winner ? `${title} closed: ${winner} won` : `${title} closed`, cardId: after.id });
      }
      break;
    }
    case "when": {
      if (before.kind !== "when") break;
      for (const [who, picks] of Object.entries(after.picks)) {
        const had = before.picks[who];
        if (had && had.length === picks.length && had.every((p) => picks.includes(p))) continue;
        const added = picks.filter((p) => !(had ?? []).includes(p));
        const labels = after.slots.filter((s) => added.includes(s.id)).map((s) => s.label);
        if (picks.length === 0) add(who, `can't make any of the times on ${title}`);
        else if (labels.length) add(who, `picked ${labels.join(" and ")} on ${title}`);
      }
      break;
    }
    case "rsvp": {
      if (before.kind !== "rsvp") break;
      for (const [who, value] of Object.entries(after.responses)) {
        if (before.responses[who] === value) continue;
        add(who, value === "in" ? `is in for ${title.replace(/^who'?s in for\s+/i, "")}` : value === "maybe" ? `is a maybe for ${title.replace(/^who'?s in for\s+/i, "")}` : `can't make ${title.replace(/^who'?s in for\s+/i, "")}`);
      }
      break;
    }
    case "bring": {
      if (before.kind !== "bring") break;
      const had = new Map(before.items.map((i) => [i.id, i.by]));
      for (const item of after.items) if (item.by && had.get(item.id) !== item.by) add(item.by, `is bringing ${item.label}`);
      break;
    }
    case "todos": {
      if (before.kind !== "todos") break;
      const had = new Map(before.items.map((i) => [i.id, i]));
      for (const item of after.items) {
        const was = had.get(item.id);
        if (item.done && !was?.done) add(item.by, `finished ${item.label}`);
        else if (item.by && was?.by !== item.by && !item.done) add(item.by, `took ${item.label}`);
      }
      break;
    }
    case "split": {
      if (before.kind !== "split") break;
      const had = new Set(before.expenses.map((e) => e.id));
      for (const e of after.expenses) if (!had.has(e.id)) add(e.by, `paid ${money(e.cents, currency)} for ${e.label}`);
      break;
    }
    case "question": {
      if (before.kind !== "question") break;
      for (const [who, text] of Object.entries(after.answers)) {
        if (before.answers[who] !== text) add(who, `answered ${title}: "${text.slice(0, 60)}"`);
      }
      break;
    }
    case "checkin": {
      if (before.kind !== "checkin") break;
      for (const [who, days] of Object.entries(after.checks)) {
        if (days.length > (before.checks[who]?.length ?? 0)) add(who, `checked in on ${title}`);
      }
      break;
    }
    case "photos": {
      if (before.kind !== "photos") break;
      const had = new Set(before.photos.map((p) => p.id));
      const fresh = after.photos.filter((p) => !had.has(p.id));
      const by = new Map<MemberId, number>();
      for (const p of fresh) by.set(p.by, (by.get(p.by) ?? 0) + 1);
      for (const [who, n] of by) add(who, `added ${n === 1 ? "a photo" : `${n} photos`} to ${title}`);
      break;
    }
    case "rides": {
      if (before.kind !== "rides") break;
      const had = new Map(before.rides.map((r) => [r.id, r]));
      for (const ride of after.rides) {
        const was = had.get(ride.id);
        if (!was) add(ride.driver, `can drive, ${ride.seats} ${ride.seats === 1 ? "seat" : "seats"}${ride.from ? ` from ${ride.from}` : ""}`);
        for (const rider of ride.riders) if (!was?.riders.includes(rider)) add(rider, `took a seat in a car on ${title}`);
      }
      break;
    }
    case "chipin": {
      if (before.kind !== "chipin") break;
      for (const [who, cents] of Object.entries(after.pledges)) {
        if (before.pledges[who] !== cents) add(who, `chipped in ${money(cents, currency)} for ${title}`);
      }
      break;
    }
    case "wheel":
      if (before.kind === "wheel" && after.result !== undefined && before.result === undefined) {
        add(after.spunBy, `spun the wheel on ${title}: ${after.result}`);
      }
      break;
    case "bill": {
      if (before.kind !== "bill") break;
      const had = new Map(before.items.map((i) => [i.id, i.by]));
      const claims = new Map<MemberId, string[]>();
      for (const item of after.items) {
        for (const who of item.by) {
          if ((had.get(item.id) ?? []).includes(who)) continue;
          claims.set(who, [...(claims.get(who) ?? []), item.label]);
        }
      }
      for (const [who, labels] of claims) add(who, `had ${labels.slice(0, 3).join(", ")}${labels.length > 3 ? ` and ${labels.length - 3} more` : ""} on ${title}`);
      if (after.paidBy && after.paidBy !== before.paidBy) add(after.paidBy, `paid ${title}`);
      break;
    }
  }
  return out;
}

/** What other people did between two snapshots of the same group, newest cards first. */
export function changesSince(before: Group, after: Group, me: MemberId): Change[] {
  const out: Change[] = [];
  const known = new Set(before.members.map((m) => m.id));
  for (const m of after.members) if (!known.has(m.id) && m.id !== me) out.push({ who: m.id, text: "joined the group" });

  const old = new Map(before.cards.map((c) => [c.id, c]));
  const answers: Change[] = [];
  for (const card of after.cards) {
    const was = old.get(card.id);
    if (!was) {
      // New cards lead: they are the biggest thing that happened.
      if (card.createdBy !== me) out.push({ who: card.createdBy, text: `posted ${card.title.replace(/\?$/, "")}`, cardId: card.id });
      continue;
    }
    if (was === card) continue;
    answers.push(...cardChanges(was, card, me, after.currency));
    if (answers.length >= MAX) break;
  }
  return [...out, ...answers].slice(0, MAX);
}

/** A snapshot small enough to keep in the browser: photos and the log are left out. */
export function snapshot(group: Group): Group {
  return {
    ...group,
    log: [],
    cards: group.cards.map((c) => (c.kind === "photos" ? { ...c, photos: c.photos.map((p) => ({ ...p, src: "" })) } : c)),
  };
}

/**
 * The demo's "yesterday": the seeded board with some of what the group did
 * since taken back out, so a first visit has something to catch up on.
 */
export function demoYesterday(group: Group): Group {
  return {
    ...group,
    cards: group.cards
      .filter((c) => c.id !== "c-rides")
      .map((c): Card => {
        switch (c.id) {
          case "c-poll":
            return c.kind === "poll" ? { ...c, votes: Object.fromEntries(Object.entries(c.votes).filter(([who]) => who !== "jordan")) } : c;
          case "c-when":
            return c.kind === "when" ? { ...c, picks: Object.fromEntries(Object.entries(c.picks).filter(([who]) => who !== "priya" && who !== "jordan")) } : c;
          case "c-rsvp":
            return c.kind === "rsvp" ? { ...c, responses: Object.fromEntries(Object.entries(c.responses).filter(([who]) => who !== "mei" && who !== "leo")) } : c;
          case "c-bring":
            return c.kind === "bring" ? { ...c, items: c.items.map((i) => (i.by === "jordan" ? { ...i, by: undefined } : i)) } : c;
          case "c-split":
            return c.kind === "split" ? { ...c, expenses: c.expenses.filter((e) => e.by !== "priya") } : c;
          default:
            return c;
        }
      }),
  };
}

/** "2 hours ago", "yesterday", "3 days ago". */
export function since(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}
