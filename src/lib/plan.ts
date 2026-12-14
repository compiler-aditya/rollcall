import { money } from "./money";
import { billSummary, chipinTotal, isClosed, isDone, pollLeaders, splitTotal, waitingOn, whenBest } from "./selectors";
import { fmtLongDate, fmtTime, listNames } from "./time";
import type { Card, Group, MemberId } from "./types";

/**
 * "Wait, what's the plan?" answered on one screen. Cards that belong to the
 * same plan (they share a plan name) are read together and boiled down to
 * what's settled (when, where, who's in, who's bringing what) and what is
 * still open. Nothing new is stored: this is only another way to read the
 * cards.
 */

export interface PlanFact {
  /** "When", "Where", "In", "Bringing"... */
  label: string;
  value: string;
  /** A second, quieter line. */
  detail?: string;
  /** The card this came from, so the fact can open it. */
  cardId: string;
  /** A web address to open, for links. */
  href?: string;
}

export interface PlanOpen {
  cardId: string;
  text: string;
}

export interface PlanSummary {
  /** The plan's name. Empty for cards that belong to no plan. */
  name: string;
  /** When it happens, if a date is set. Used to put the soonest plan first. */
  at?: number;
  facts: PlanFact[];
  open: PlanOpen[];
  cards: number;
}

const ORDER = ["When", "Where", "Decided", "In", "Maybe", "Out", "Bringing", "Rides", "Schedule", "To do", "Costs", "Collected", "Link", "Note"];

/** "Sam, Priya and Mei". A plan names everyone, since the point is to see who. */
function everyone(list: string[]): string {
  if (list.length <= 2) return list.join(" and ");
  if (list.length > 8) return `${list.slice(0, 7).join(", ")} and ${list.length - 7} others`;
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

/**
 * The person reading or sending the plan, and the word for them: "you" on
 * their own screen, "me" in a message they send to the chat.
 */
export interface PlanReader {
  id: MemberId;
  word: "you" | "me";
}

function read(
  card: Card,
  group: Group,
  now: number,
  facts: PlanFact[],
  open: PlanOpen[],
  reader: PlanReader | undefined,
): number | undefined {
  const id = card.id;
  const isReader = (memberId: MemberId | undefined) => reader !== undefined && memberId === reader.id;
  const who = (memberId: MemberId | undefined) =>
    isReader(memberId) ? reader!.word : group.members.find((m) => m.id === memberId)?.short;
  /** Names in the group's order, with the reader last, as people say it: "Sam, Priya and me". */
  const names = (ids: MemberId[]) => {
    const others = ids.filter((m) => !isReader(m));
    const ordered = others.length === ids.length ? others : [...others, reader!.id];
    return everyone(ordered.flatMap((m) => who(m) ?? []));
  };
  const waiting = waitingOn(card, group.members);
  const waitingNames = names(waiting.map((m) => m.id));
  const answered = group.members.length - waiting.length;

  switch (card.kind) {
    case "countdown":
      facts.push({ label: "When", value: `${fmtLongDate(card.at)}, ${fmtTime(card.at)}`, detail: card.title, cardId: id });
      return card.at;
    case "when": {
      const best = whenBest(card);
      if (isClosed(card) && best) facts.push({ label: "When", value: best.label, detail: card.title, cardId: id });
      else {
        open.push({
          cardId: id,
          text: best
            ? `${card.title} ${best.label} leads, ${answered} of ${group.members.length} answered.`
            : `${card.title} Nobody has answered yet.`,
        });
      }
      return undefined;
    }
    case "place":
      facts.push({ label: "Where", value: card.address, detail: card.note ?? card.title, cardId: id });
      return undefined;
    case "poll": {
      const winner = card.options.find((o) => o.id === card.winnerId)?.label;
      if (isClosed(card)) {
        if (winner) facts.push({ label: "Decided", value: winner, detail: card.title, cardId: id });
      } else {
        const leader = pollLeaders(card)[0];
        open.push({
          cardId: id,
          text: leader
            ? `${card.title} ${leader.label} leads, ${answered} of ${group.members.length} voted.`
            : `${card.title} Nobody has voted yet.`,
        });
      }
      return undefined;
    }
    case "wheel":
      if (card.result !== undefined) facts.push({ label: "Decided", value: card.result, detail: card.title, cardId: id });
      else open.push({ cardId: id, text: `${card.title} The wheel hasn't been spun.` });
      return undefined;
    case "rsvp": {
      const by = (value: string) => group.members.filter((m) => card.responses[m.id] === value).map((m) => m.id);
      const yes = by("in");
      const maybe = by("maybe");
      const no = by("out");
      if (yes.length) {
        facts.push({ label: "In", value: names(yes), detail: `${yes.length} of ${group.members.length}`, cardId: id });
      }
      if (maybe.length) facts.push({ label: "Maybe", value: names(maybe), cardId: id });
      if (no.length) facts.push({ label: "Out", value: names(no), cardId: id });
      if (waiting.length) open.push({ cardId: id, text: `${card.title} Waiting on ${waitingNames}.` });
      return undefined;
    }
    case "bring": {
      const taken = card.items.filter((i) => i.by);
      const free = card.items.filter((i) => !i.by);
      if (taken.length) {
        facts.push({ label: "Bringing", value: taken.map((i) => `${i.label} (${who(i.by) ?? "someone"})`).join(", "), cardId: id });
      }
      if (free.length) open.push({ cardId: id, text: `Still needed: ${listNames(free.map((i) => i.label))}.` });
      return undefined;
    }
    case "todos": {
      const done = card.items.filter((i) => i.done).length;
      const unowned = card.items.filter((i) => !i.done && !i.by);
      if (card.items.length) facts.push({ label: "To do", value: `${done} of ${card.items.length} done`, detail: card.title, cardId: id });
      if (unowned.length) open.push({ cardId: id, text: `Nobody has taken: ${listNames(unowned.map((i) => i.label))}.` });
      return undefined;
    }
    case "rides":
      if (card.rides.length) {
        facts.push({
          label: "Rides",
          value: card.rides
            .map((r) => {
              const left = Math.max(0, r.seats - r.riders.length);
              const riders = r.riders.length ? ` with ${names(r.riders)}` : "";
              const driver = isReader(r.driver)
                ? reader!.word === "me" ? "I drive" : "You drive"
                : `${who(r.driver) ?? "Someone"} drives`;
              return `${driver}${riders} (${left === 0 ? "full" : `${left} left`})`;
            })
            .join(" · "),
          cardId: id,
        });
      } else open.push({ cardId: id, text: `${card.title} No cars yet.` });
      return undefined;
    case "itinerary":
      if (card.stops.length) {
        const first = card.stops[0];
        facts.push({
          label: "Schedule",
          value: `${card.stops.length} stops, starting ${first.time ? `${first.time} ` : ""}${first.label}`.trim(),
          detail: card.title,
          cardId: id,
        });
      }
      return undefined;
    case "split": {
      const total = splitTotal(card);
      if (total > 0) {
        const each = Math.round(total / Math.max(1, group.members.length));
        facts.push({ label: "Costs", value: `${money(total, group.currency)} so far, ${money(each, group.currency)} each`, detail: card.title, cardId: id });
      }
      return undefined;
    }
    case "bill": {
      const sum = billSummary(card);
      facts.push({ label: "Bill", value: money(sum.totalCents, group.currency), detail: card.place ?? card.title, cardId: id });
      if (sum.unclaimedCents > 0) open.push({ cardId: id, text: `${card.title} ${money(sum.unclaimedCents, group.currency)} isn't claimed yet.` });
      return undefined;
    }
    case "chipin": {
      const total = chipinTotal(card);
      facts.push({ label: "Collected", value: `${money(total, group.currency)} of ${money(card.goalCents, group.currency)}`, detail: card.title, cardId: id });
      return undefined;
    }
    case "link":
      facts.push({ label: "Link", value: card.title, detail: card.note, cardId: id, href: card.url });
      return undefined;
    case "note":
      facts.push({ label: "Note", value: card.body, detail: card.title, cardId: id });
      return undefined;
    case "question":
      if (waiting.length && !isDone(card, now)) open.push({ cardId: id, text: `${card.title} Waiting on ${waitingNames}.` });
      return undefined;
    default:
      return undefined;
  }
}

/**
 * Every plan on the board, soonest first, then cards that belong to no plan.
 * Pass the reader to have them written as "you" or "me" instead of by name.
 */
export function planSummaries(group: Group, now: number, reader?: PlanReader): PlanSummary[] {
  const byName = new Map<string, Card[]>();
  for (const card of group.cards) {
    const name = card.plan ?? "";
    byName.set(name, [...(byName.get(name) ?? []), card]);
  }

  const out: PlanSummary[] = [];
  for (const [name, cards] of byName) {
    const facts: PlanFact[] = [];
    const open: PlanOpen[] = [];
    let at: number | undefined;
    for (const card of cards) {
      const when = read(card, group, now, facts, open, reader);
      if (when !== undefined && (at === undefined || when < at)) at = when;
    }
    if (facts.length === 0 && open.length === 0) continue;
    facts.sort((a, b) => ORDER.indexOf(a.label) - ORDER.indexOf(b.label));
    out.push({ name, at, facts, open, cards: cards.length });
  }

  return out.sort((a, b) => {
    // Named plans first, the soonest date at the top. Loose cards go last.
    if (!a.name !== !b.name) return a.name ? -1 : 1;
    if (a.at !== undefined && b.at !== undefined) return a.at - b.at;
    if ((a.at === undefined) !== (b.at === undefined)) return a.at !== undefined ? -1 : 1;
    return 0;
  });
}

/** A plan as a message for the chat. The link is added by the caller. */
export function planMessage(plan: PlanSummary, group: Group): string {
  const lines = [plan.name || group.name];
  for (const fact of plan.facts) {
    if (fact.label === "Note" || fact.label === "Link") continue;
    const label =
      fact.label === "Decided" && fact.detail
        ? fact.detail.replace(/\?$/, "")
        : fact.label === "In" && fact.detail
          ? `In (${fact.detail})`
          : fact.label;
    lines.push(`${label}: ${fact.value}`);
  }
  if (plan.open.length) {
    lines.push("Still open:");
    for (const item of plan.open.slice(0, 6)) lines.push(`• ${item.text}`);
  }
  return lines.join("\n");
}

/** The plan names in use, for the "part of" field when adding or editing a card. */
export function planNames(group: Group): string[] {
  return [...new Set(group.cards.flatMap((c) => (c.plan ? [c.plan] : [])))];
}
