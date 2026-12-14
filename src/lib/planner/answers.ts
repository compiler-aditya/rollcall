import { BOARD_COLORS, CARD_COLORS, COLOR_MODES, PATTERNS } from "../look";
import { isCurrency, money, UPI_ID } from "../money";
import type { ActionBody } from "../reducer";
import { checkinDays, isClosed, isDone, MAX_PINNED } from "../selectors";
import { dayKey } from "../time";
import { rideWords } from "./materialize";
import type { Card, Group, MemberId, Suggestion } from "../types";
import type { Answer, BoardCard } from "./schema";

/**
 * Answering by voice or by typing: "I'm in", "vote tacos", "I'll bring
 * drinks". An answer names a card and what to do on it. Nothing here trusts
 * where the answer came from: each one is checked against the real board
 * before it becomes an action, so a wrong id or a closed poll does nothing.
 */

/**
 * The board as the model sees it: every card, cut down to what is needed to
 * point at it and its parts. Open cards come first. Nobody's answers, votes
 * or amounts are included, only whether an item or seat is taken and whether
 * it is the speaker's own.
 */
export function boardFor(group: Group, now: number, me?: MemberId): BoardCard[] {
  const open = group.cards.filter((c) => !isDone(c, now));
  const closed = group.cards.filter((c) => isDone(c, now));
  const out: BoardCard[] = [];
  for (const card of [...open, ...closed]) {
    const base: BoardCard = { id: card.id, kind: card.kind, title: card.title.slice(0, 140) };
    if (isDone(card, now)) base.closed = true;
    if (card.pinned) base.pinned = true;
    switch (card.kind) {
      case "poll":
        base.options = card.options.map((o) => ({ id: o.id, label: o.label }));
        break;
      case "when":
        base.options = card.slots.map((o) => ({
          id: o.id,
          label: o.label,
          mine: me ? (card.picks[me] ?? []).includes(o.id) : undefined,
        }));
        break;
      case "bring":
        base.options = card.items.map((i) => ({ id: i.id, label: i.label, taken: Boolean(i.by), mine: me ? i.by === me : undefined }));
        break;
      case "todos":
        base.options = card.items.map((i) => ({
          id: i.id,
          label: i.label,
          taken: Boolean(i.by),
          done: i.done,
          mine: me ? i.by === me : undefined,
        }));
        break;
      case "bill":
        base.options = card.items.map((i) => ({
          id: i.id,
          label: `${i.label}, ${money(i.cents, group.currency)}`.slice(0, 80),
          taken: i.by.length > 0,
          mine: me ? i.by.includes(me) : undefined,
        }));
        break;
      case "rides": {
        const name = (id: MemberId) => group.members.find((m) => m.id === id)?.short ?? "Someone";
        base.options = card.rides.map((r) => ({
          id: r.id,
          label: `${name(r.driver)}'s car, ${r.seats - r.riders.length} of ${r.seats} seats free${r.from ? `, from ${r.from}` : ""}`.slice(0, 80),
          taken: r.riders.length >= r.seats,
          mine: me ? r.driver === me || r.riders.includes(me) : undefined,
        }));
        break;
      }
    }
    for (const option of base.options ?? []) {
      if (option.mine === undefined) delete option.mine;
      if (option.done === undefined) delete option.done;
      if (option.taken === undefined) delete option.taken;
    }
    out.push(base);
    if (out.length >= 40) break;
  }
  return out;
}

/** Something the board itself should do that is not a change to the group: open a view, a card, a sheet. */
export type BoardEffect =
  | { type: "view"; view: "board" | "list" | "plan" }
  | { type: "focus"; cardId: string }
  | { type: "share"; cardId: string }
  | { type: "removed"; card: Card; beforeId: string | null };

export interface Done {
  actions: ActionBody[];
  /** What happened, in a few words, for the toast and the spoken reply. */
  said: string[];
  /** What the board should show or open. */
  effects: BoardEffect[];
}

/** Spoken colour words for the card colours, e.g. "pink" is the Rose swatch. */
const COLOR_WORDS: Record<string, string> = {
  white: "white",
  yellow: "butter",
  butter: "butter",
  cream: "butter",
  orange: "peach",
  peach: "peach",
  pink: "rose",
  rose: "rose",
  red: "rose",
  purple: "lilac",
  violet: "lilac",
  lilac: "lilac",
  blue: "sky",
  sky: "sky",
  green: "mint",
  mint: "mint",
  brown: "sand",
  beige: "sand",
  sand: "sand",
  tan: "sand",
};
const BOARD_WORDS: Record<string, string> = {
  ...Object.fromEntries(BOARD_COLORS.map((c) => [c.id, c.id])),
  white: "paper",
  paper: "paper",
  default: "paper",
  yellow: "butter",
  pink: "blush",
  red: "blush",
  purple: "lilac",
  blue: "sky",
  green: "mint",
  brown: "sand",
  beige: "sand",
};

const colorId = (word: string, table: Record<string, string>) => table[word.trim().toLowerCase()];

/**
 * Turn answers into actions, dropping any that don't fit the board as it is
 * now. Every action here is one a person could make by tapping the board.
 */
export function answersToActions(
  group: Group,
  me: MemberId,
  answers: Answer[],
  newId: () => string,
  now: number = Date.now(),
): Done {
  const actions: ActionBody[] = [];
  const said: string[] = [];
  const effects: BoardEffect[] = [];
  const any = (id: string) => group.cards.find((c) => c.id === id);
  const find = <K extends Card["kind"]>(id: string, ...kinds: K[]) => {
    const card = group.cards.find((c) => c.id === id);
    return card && (kinds as string[]).includes(card.kind) ? (card as Extract<Card, { kind: K }>) : undefined;
  };

  for (const answer of answers.slice(0, 10)) {
    switch (answer.do) {
      case "vote": {
        const card = find(answer.cardId, "poll");
        const option = card?.options.find((o) => o.id === answer.optionId);
        if (!card || !option || card.closedAt !== undefined) break;
        // Voting for the same thing twice would take the vote back.
        if (card.votes[me] !== option.id) actions.push({ type: "poll.vote", cardId: card.id, optionId: option.id });
        said.push(`Voted ${option.label}`);
        break;
      }
      case "rsvp": {
        const card = find(answer.cardId, "rsvp");
        if (!card) break;
        if (card.responses[me] !== answer.value) actions.push({ type: "rsvp.set", cardId: card.id, value: answer.value });
        const word = answer.value === "in" ? "You're in" : answer.value === "out" ? "You're out" : "You're a maybe";
        said.push(`${word} for ${card.title.replace(/\?$/, "").replace(/^who'?s in for\s+/i, "")}`);
        break;
      }
      case "claim": {
        const card = find(answer.cardId, "bring", "todos");
        const item = card?.items.find((i) => i.id === answer.itemId);
        if (!card || !item || item.by) break;
        actions.push({ type: card.kind === "bring" ? "bring.claim" : "todos.claim", cardId: card.id, itemId: item.id });
        said.push(card.kind === "bring" ? `You're bringing ${item.label}` : `"${item.label}" is yours`);
        break;
      }
      case "add_item": {
        const card = find(answer.cardId, "bring", "todos");
        const label = answer.label.trim().replace(/\s+/g, " ").slice(0, 60);
        if (!card || !label) break;
        const itemId = newId();
        if (card.kind === "bring") {
          actions.push({ type: "bring.add", cardId: card.id, itemId, label });
          if (answer.claim) actions.push({ type: "bring.claim", cardId: card.id, itemId });
        } else {
          actions.push({ type: "todos.add", cardId: card.id, itemId, label });
          if (answer.claim) actions.push({ type: "todos.claim", cardId: card.id, itemId });
        }
        said.push(answer.claim && card.kind === "bring" ? `You're bringing ${label}` : `Added ${label}`);
        break;
      }
      case "answer": {
        const card = find(answer.cardId, "question");
        const text = answer.text.trim().slice(0, 280);
        if (!card || !text) break;
        actions.push({ type: "question.answer", cardId: card.id, text });
        said.push("Answer saved");
        break;
      }
      case "ack": {
        const card = find(answer.cardId, "note");
        if (!card || card.seenBy.includes(me)) break;
        actions.push({ type: "note.ack", cardId: card.id });
        said.push(`Marked "${card.title}" as seen`);
        break;
      }
      case "pledge": {
        const card = find(answer.cardId, "chipin");
        const cents = Math.round(answer.amount * 100);
        if (!card || !Number.isFinite(cents) || cents <= 0) break;
        actions.push({ type: "chipin.pledge", cardId: card.id, cents });
        said.push(`You're in for ${money(cents, group.currency)}`);
        break;
      }
      case "pick_slots": {
        const card = find(answer.cardId, "when");
        if (!card || isClosed(card)) break;
        const mine = card.picks[me] ?? [];
        const slots = card.slots.filter((s) => answer.slotIds.includes(s.id));
        if (slots.length === 0) break;
        for (const slot of slots) {
          if (!mine.includes(slot.id)) actions.push({ type: "when.toggle", cardId: card.id, slotId: slot.id });
        }
        said.push(`${slots.map((s) => s.label).join(" and ")} ${slots.length === 1 ? "works" : "work"} for you`);
        break;
      }
      case "no_slots": {
        const card = find(answer.cardId, "when");
        if (!card || isClosed(card)) break;
        actions.push({ type: "when.none", cardId: card.id });
        said.push("None of those times work for you");
        break;
      }
      case "spin": {
        const card = find(answer.cardId, "wheel");
        if (!card || card.result !== undefined || card.names.length < 2) break;
        const result = card.names[Math.floor(Math.random() * card.names.length)];
        actions.push({ type: "wheel.spin", cardId: card.id, result });
        said.push(`The wheel picked ${result}`);
        break;
      }
      case "tick": {
        const card = find(answer.cardId, "todos");
        const item = card?.items.find((i) => i.id === answer.itemId);
        if (!card || !item || item.done === answer.done) break;
        actions.push({ type: "todos.toggle", cardId: card.id, itemId: item.id });
        said.push(answer.done ? `Ticked off ${item.label}` : `${item.label} is open again`);
        break;
      }
      case "release": {
        const card = find(answer.cardId, "bring", "todos");
        const item = card?.items.find((i) => i.id === answer.itemId);
        // You can only give back what you took, and a finished to-do stays done.
        if (!card || !item || item.by !== me || ("done" in item && item.done)) break;
        actions.push({ type: card.kind === "bring" ? "bring.claim" : "todos.claim", cardId: card.id, itemId: item.id });
        said.push(`You gave back ${item.label}`);
        break;
      }
      case "expense": {
        const card = find(answer.cardId, "split");
        const label = answer.label.trim().replace(/\s+/g, " ").slice(0, 60);
        const cents = Math.round(answer.amount * 100);
        if (!card || !label || !Number.isFinite(cents) || cents <= 0 || cents > 100_000_00) break;
        actions.push({ type: "split.add", cardId: card.id, expenseId: newId(), label, cents });
        said.push(`Added ${money(cents, group.currency)} for ${label}, paid by you`);
        break;
      }
      case "checkin": {
        const card = find(answer.cardId, "checkin");
        const today = dayKey(now);
        if (!card || !checkinDays(card).includes(today)) break;
        if ((card.checks[me] ?? []).includes(today)) {
          said.push("You already checked in today");
          break;
        }
        actions.push({ type: "checkin.mark", cardId: card.id, day: today });
        said.push(`Checked in on ${card.title}`);
        break;
      }
      case "offer_ride": {
        const card = find(answer.cardId, "rides");
        const seats = Math.round(answer.seats);
        if (!card || !Number.isFinite(seats) || seats < 1 || seats > 8) break;
        const mine = card.rides.find((r) => r.driver === me);
        const from = answer.from?.trim().slice(0, 60) || undefined;
        actions.push({ type: "rides.offer", cardId: card.id, rideId: mine?.id ?? newId(), seats, from });
        said.push(`You're driving, with ${seats} ${seats === 1 ? "seat" : "seats"}`);
        break;
      }
      case "join_ride": {
        const card = find(answer.cardId, "rides");
        const ride = card?.rides.find((r) => r.id === answer.rideId);
        if (!card || !ride || ride.driver === me || ride.riders.includes(me) || ride.riders.length >= ride.seats) break;
        if (card.rides.some((r) => r.driver === me)) break;
        actions.push({ type: "rides.join", cardId: card.id, rideId: ride.id });
        const driver = group.members.find((m) => m.id === ride.driver)?.short ?? "them";
        said.push(`You're riding with ${driver}`);
        break;
      }
      case "leave_ride": {
        const card = find(answer.cardId, "rides");
        if (!card) break;
        const driving = card.rides.find((r) => r.driver === me);
        const riding = card.rides.find((r) => r.riders.includes(me));
        if (driving) {
          actions.push({ type: "rides.cancel", cardId: card.id, rideId: driving.id });
          said.push("Your ride is cancelled");
        } else if (riding) {
          actions.push({ type: "rides.join", cardId: card.id, rideId: riding.id });
          said.push("You gave up your seat");
        }
        break;
      }
      case "close": {
        const card = find(answer.cardId, "poll", "when");
        if (!card || isClosed(card)) break;
        actions.push({ type: card.kind === "poll" ? "poll.close" : "when.close", cardId: card.id });
        said.push(`Closed ${card.title}`);
        break;
      }
      case "pin": {
        const card = any(answer.cardId);
        if (!card || Boolean(card.pinned) === answer.pinned) break;
        if (answer.pinned && group.cards.filter((c) => c.pinned).length >= MAX_PINNED) {
          said.push(`Only ${MAX_PINNED} cards can be pinned. Unpin one first`);
          break;
        }
        actions.push({ type: "card.pin", cardId: card.id, pinned: answer.pinned });
        said.push(`${answer.pinned ? "Pinned" : "Unpinned"} ${card.title}`);
        break;
      }
      case "remove": {
        const card = any(answer.cardId);
        if (!card) break;
        const index = group.cards.indexOf(card);
        actions.push({ type: "card.remove", cardId: card.id });
        effects.push({ type: "removed", card, beforeId: group.cards[index + 1]?.id ?? null });
        said.push(`Removed ${card.title}`);
        break;
      }
      case "recolor": {
        const card = any(answer.cardId);
        const color = colorId(answer.color, COLOR_WORDS) ?? CARD_COLORS.find((c) => c.id === answer.color)?.id;
        if (!card || !color) break;
        actions.push({ type: "card.style", cardId: card.id, color });
        said.push(`${card.title} is ${CARD_COLORS.find((c) => c.id === color)?.name.toLowerCase()} now`);
        break;
      }
      case "rename": {
        const card = any(answer.cardId);
        const title = answer.title.trim().replace(/\s+/g, " ").slice(0, 100);
        if (!card || !title || title === card.title) break;
        actions.push({ type: "card.edit", cardId: card.id, card: { ...card, title } as Card });
        said.push(`Renamed it to ${title}`);
        break;
      }
      case "add_option": {
        const card = find(answer.cardId, "poll", "when");
        const label = answer.label.trim().replace(/\s+/g, " ").slice(0, 60);
        if (!card || !label || isClosed(card)) break;
        const list = card.kind === "poll" ? card.options : card.slots;
        if (list.length >= 8 || list.some((o) => o.label.toLowerCase() === label.toLowerCase())) break;
        const next = [...list, { id: newId(), label }];
        actions.push({
          type: "card.edit",
          cardId: card.id,
          card: (card.kind === "poll" ? { ...card, options: next } : { ...card, slots: next }) as Card,
        });
        said.push(`Added ${label} to ${card.title}`);
        break;
      }
      case "move": {
        const card = any(answer.cardId);
        if (!card) break;
        const others = group.cards.filter((c) => c.id !== card.id);
        actions.push({ type: "card.move", cardId: card.id, beforeId: answer.to === "top" ? (others[0]?.id ?? null) : null });
        said.push(`Moved ${card.title} to the ${answer.to}`);
        break;
      }
      case "focus": {
        const card = any(answer.cardId);
        if (!card) break;
        effects.push({ type: "focus", cardId: card.id });
        said.push(`Here's ${card.title}`);
        break;
      }
      case "share": {
        const card = any(answer.cardId);
        if (!card) break;
        effects.push({ type: "share", cardId: card.id });
        said.push(`Ready to send ${card.title} to the chat`);
        break;
      }
      case "view": {
        effects.push({ type: "view", view: answer.view });
        said.push(answer.view === "plan" ? "Here's the plan" : `Showing the ${answer.view}`);
        break;
      }
      case "currency": {
        const code = answer.code.trim().toUpperCase();
        if (!isCurrency(code) || code === group.currency) break;
        actions.push({ type: "group.set", currency: code });
        said.push(`Amounts are in ${code} now`);
        break;
      }
      case "rename_group": {
        const name = answer.name.trim().replace(/\s+/g, " ").slice(0, 60);
        if (!name || name === group.name) break;
        actions.push({ type: "group.set", name });
        said.push(`The group is called ${name} now`);
        break;
      }
      case "look": {
        const bg = answer.bg ? colorId(answer.bg, BOARD_WORDS) : undefined;
        const pattern = PATTERNS.find((p) => p.id === answer.pattern?.toLowerCase())?.id;
        const cards = COLOR_MODES.find((m) => m.id === answer.cards?.toLowerCase())?.id;
        if (!bg && !pattern && !cards) break;
        actions.push({ type: "group.set", look: { ...group.look, ...(bg ? { bg } : {}), ...(pattern ? { pattern } : {}), ...(cards ? { cards } : {}) } });
        said.push("The board has a new look");
        break;
      }
      case "upi": {
        const upi = answer.upi.trim();
        if (!UPI_ID.test(upi)) break;
        actions.push({ type: "member.upi", upi });
        said.push("Your UPI ID is saved");
        break;
      }
      case "had": {
        const card = find(answer.cardId, "bill");
        const item = card?.items.find((i) => i.id === answer.itemId);
        if (!card || !item) break;
        actions.push({ type: "bill.toggle", cardId: card.id, itemId: item.id });
        said.push(item.by.includes(me) ? `${item.label} is off your share` : `${item.label} is on your share`);
        break;
      }
      case "paid_bill": {
        const card = find(answer.cardId, "bill");
        if (!card) break;
        if (card.paidBy !== me) actions.push({ type: "bill.paid", cardId: card.id });
        said.push(`You paid ${card.title}`);
        break;
      }
    }
  }
  return { actions, said, effects };
}

/**
 * The answer a chat suggestion stands for, on the card as it is now. Null when
 * it no longer fits (the option was renamed, the car is full): then the person
 * answers by hand. Used when someone taps Confirm on what they said.
 */
export function suggestionToAnswer(card: Card, s: Suggestion, group: Group): Answer | null {
  const same = (a: string) => a.trim().toLowerCase() === s.answer.trim().toLowerCase();
  switch (card.kind) {
    case "poll": {
      const option = card.options.find((o) => same(o.label));
      return option ? { do: "vote", cardId: card.id, optionId: option.id } : null;
    }
    case "when": {
      const slot = card.slots.find((o) => same(o.label));
      return slot ? { do: "pick_slots", cardId: card.id, slotIds: [slot.id] } : null;
    }
    case "rsvp":
      return s.answer === "in" || s.answer === "maybe" || s.answer === "out" ? { do: "rsvp", cardId: card.id, value: s.answer } : null;
    case "bring": {
      const item = card.items.find((i) => same(i.label));
      if (item) return item.by ? null : { do: "claim", cardId: card.id, itemId: item.id };
      return { do: "add_item", cardId: card.id, label: s.answer, claim: true };
    }
    case "todos": {
      const item = card.items.find((i) => same(i.label));
      return item && !item.by ? { do: "claim", cardId: card.id, itemId: item.id } : null;
    }
    case "rides": {
      const ride = rideWords(s.answer);
      if (!ride) return null;
      if ("drive" in ride) return { do: "offer_ride", cardId: card.id, seats: ride.drive, from: null };
      const driver = group.members.find((m) => m.short.toLowerCase() === ride.with.trim().toLowerCase());
      const car = driver && card.rides.find((r) => r.driver === driver.id && r.riders.length < r.seats);
      return car ? { do: "join_ride", cardId: card.id, rideId: car.id } : null;
    }
    case "question":
      return { do: "answer", cardId: card.id, text: s.answer };
    case "chipin": {
      const amount = Number(s.answer);
      return Number.isFinite(amount) && amount > 0 ? { do: "pledge", cardId: card.id, amount } : null;
    }
    default:
      return null;
  }
}

const STOP = new Set("a an the for to of in on at and or is are i im i'm ill i'll me my we our us it this that with who whos who's what".split(" "));
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));

/** How many of the text's words appear in the label. */
function overlap(text: string[], label: string): number {
  const have = new Set(words(label));
  return text.filter((w) => have.has(w)).length;
}

/** The card that best matches what was said. With only one candidate, that one. */
function best<T extends Card>(cards: T[], said: string[]): T | undefined {
  if (cards.length <= 1) return cards[0];
  const scored = cards.map((card) => ({ card, score: overlap(said, card.title) })).sort((a, b) => b.score - a.score);
  // Two cards that match equally well means we don't know which one was meant.
  if (scored[0].score === 0 || scored[0].score === scored[1].score) return undefined;
  return scored[0].card;
}

/** Words people use for each kind of card: "the dinner poll", "the rides card". */
const KIND_WORDS: Record<Card["kind"], string[]> = {
  poll: ["poll", "vote", "voting"],
  when: ["times", "dates", "date", "availability"],
  wheel: ["wheel"],
  rsvp: ["rsvp", "headcount", "invite"],
  countdown: ["countdown"],
  bring: ["bring", "potluck"],
  todos: ["todo", "todos", "tasks", "checklist"],
  itinerary: ["itinerary", "agenda", "schedule"],
  split: ["costs", "expenses", "split"],
  chipin: ["chip", "gift", "collection", "fund"],
  rides: ["rides", "ride", "carpool", "cars"],
  place: ["place", "location", "address", "map"],
  link: ["link"],
  note: ["note"],
  question: ["question"],
  checkin: ["challenge", "streak", "checkin"],
  photos: ["photos", "photo", "pictures"],
  bill: ["bill", "receipt", "check", "tab"],
};

/**
 * The card a spoken name points at, from any cards. Naming a kind ("the
 * dinner poll") narrows to cards of that kind; the title counts most, then the
 * plan the card belongs to. Unsure means nothing.
 */
function pickCard<T extends Card>(cards: T[], said: string[]): T | undefined {
  const kinds = new Set((Object.keys(KIND_WORDS) as Card["kind"][]).filter((k) => KIND_WORDS[k].some((w) => said.includes(w))));
  const narrowed = kinds.size ? cards.filter((c) => kinds.has(c.kind)) : cards;
  const pool = narrowed.length ? narrowed : cards;
  if (pool.length <= 1) return pool[0];
  const scored = pool
    .map((card) => ({ card, score: overlap(said, card.title) * 2 + Math.min(1, overlap(said, card.plan ?? "")) }))
    .sort((a, b) => b.score - a.score);
  if (scored[0].score === 0 || scored[0].score === scored[1].score) return undefined;
  return scored[0].card;
}

/**
 * The no-AI version: spot the few things people say most often. It only
 * answers when it is sure which card was meant. Anything else returns nothing,
 * and the sentence is treated as a request for a new card instead.
 */
export function answersFromText(input: string, group: Group, now: number): Answer[] {
  const text = input.trim().toLowerCase().replace(/[’`]/g, "'").replace(/[.!?]+$/, "");
  if (!text || text.length > 200) return [];
  const said = words(text);
  const open = group.cards.filter((c) => !isDone(c, now));
  const ofKind = <K extends Card["kind"]>(cards: Card[], ...kinds: K[]) =>
    cards.filter((c): c is Extract<Card, { kind: K }> => (kinds as string[]).includes(c.kind));

  // Board views.
  const view = text.match(/^(?:show|switch to|go to|open)(?: me)?(?: the)? (board|list|plan)(?: view)?$/);
  if (view) return [{ do: "view", view: view[1] as "board" | "list" | "plan" }];

  // Check in on a streak.
  if (/\b(check (?:me )?in|checked in|check-in|mark (?:me|today)|did (?:my|the|today'?s)|done (?:my|today'?s))\b/.test(text)) {
    const card = best(ofKind(open, "checkin"), said);
    return card ? [{ do: "checkin", cardId: card.id }] : [];
  }

  // Spin a wheel.
  if (/\bspin\b/.test(text)) {
    const card = best(ofKind(open, "wheel"), said);
    return card ? [{ do: "spin", cardId: card.id }] : [];
  }

  // "I paid 40 for gas".
  const paid = text.match(/\bi (?:paid|spent|put in|covered) (?:\D{0,3})?(\d+(?:\.\d+)?)\D{0,4}(?: (?:for|on) (?:the )?(.+))?$/);
  if (paid) {
    const card = best(ofKind(open, "split"), said);
    const label = (paid[2] ?? "").trim();
    return card && label ? [{ do: "expense", cardId: card.id, label: label[0].toUpperCase() + label.slice(1), amount: Number(paid[1]) }] : [];
  }

  // Rides.
  const drive = text.match(/\bi (?:can|could|will|'ll) drive\b(?:.*?\b(\d|one|two|three|four|five|six|seven)\b(?: free)? (?:seats?|spots?|people))?/);
  if (drive) {
    const card = best(ofKind(open, "rides"), said);
    const n = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 } as Record<string, number>;
    const seats = drive[1] ? (n[drive[1]] ?? Number(drive[1])) : 3;
    return card ? [{ do: "offer_ride", cardId: card.id, seats, from: null }] : [];
  }
  const ride = text.match(/\b(?:i need a (?:ride|seat|lift)|(?:i'?ll |can i |let me )?(?:ride|go|come) with (\w+)|give me a (?:ride|lift))\b/);
  if (ride) {
    const card = best(ofKind(open, "rides"), said);
    if (!card) return [];
    const free = card.rides.filter((r) => r.riders.length < r.seats);
    const named = ride[1]
      ? free.find((r) => group.members.find((m) => m.id === r.driver)?.short.toLowerCase() === ride[1])
      : free[0];
    return named ? [{ do: "join_ride", cardId: card.id, rideId: named.id }] : [];
  }

  // Ticking off a to-do: "mark buy firewood done", "I booked the cabin", "firewood is done".
  const tick =
    text.match(/^(?:mark|tick(?: off)?|check off|cross off)(?: the)? (.+?)(?: as)?(?: done| finished| complete)?$/) ??
    text.match(/^(.+?) (?:is|are) (?:done|finished|sorted|booked)$/) ??
    text.match(/^i (?:booked|bought|did|made|finished|sorted|got|rented|packed) (?:the |a |an |some )?(.+)$/);
  if (tick) {
    const target = words(tick[1]);
    for (const card of ofKind(open, "todos")) {
      const item = card.items.find((i) => !i.done && overlap(target, i.label) > 0);
      if (item) return [{ do: "tick", cardId: card.id, itemId: item.id, done: true }];
    }
  }

  // Close voting.
  const close = text.match(/^(?:close|end|stop|finish)(?: the)? (?:poll|vote|voting)(?: on| for)?(.*)$/);
  if (close) {
    const card = pickCard(ofKind(open, "poll", "when"), said);
    return card ? [{ do: "close", cardId: card.id }] : [];
  }

  // Pin, unpin, remove, open, share: any card, by its title.
  const onCard = text.match(/^(unpin|pin|remove|delete|open|show me|share|send)(?: the)? (.+?)(?: card)?(?: to the (?:group )?chat)?$/);
  if (onCard) {
    const card = pickCard(group.cards, words(onCard[2]));
    if (card) {
      const verb = onCard[1];
      if (verb === "pin" || verb === "unpin") return [{ do: "pin", cardId: card.id, pinned: verb === "pin" }];
      if (verb === "remove" || verb === "delete") return [{ do: "remove", cardId: card.id }];
      if (verb === "share" || verb === "send") return [{ do: "share", cardId: card.id }];
      return [{ do: "focus", cardId: card.id }];
    }
  }

  const rsvp: "in" | "out" | "maybe" | null =
    /\b(i'?m out|i am out|count me out|can'?t make it|i can'?t (?:come|make it|go)|not coming|i'?m not (?:coming|in))\b/.test(text)
      ? "out"
      : /\b(i'?m in\b|i am in\b|count me in|i'?m coming|i'?ll be there|i can make it|i'?m down\b)/.test(text)
        ? "in"
        : /\b(i'?m a maybe|maybe for me|put me (?:down )?as (?:a )?maybe|i might (?:come|make it))\b/.test(text)
          ? "maybe"
          : null;
  if (rsvp) {
    const card = best(open.filter((c) => c.kind === "rsvp"), said);
    return card ? [{ do: "rsvp", cardId: card.id, value: rsvp }] : [];
  }

  const bring = text.match(/\bi(?:'ll| will| can| could)? (?:bring|get|grab|take care of) (?:the |some |a |an )?(.+)$/);
  if (bring) {
    const what = bring[1].replace(/[.!]+$/, "").trim();
    const lists = open.filter((c) => c.kind === "bring");
    const target = words(what);
    for (const card of lists) {
      if (card.kind !== "bring") continue;
      const item = card.items.find((i) => !i.by && overlap(target, i.label) > 0);
      if (item) return [{ do: "claim", cardId: card.id, itemId: item.id }];
    }
    if (lists.length === 1 && what) return [{ do: "add_item", cardId: lists[0].id, label: what[0].toUpperCase() + what.slice(1), claim: true }];
    return [];
  }

  const vote = text.match(/\b(?:i )?(?:vote|voting|my vote is|i pick|i choose|i'?d go (?:with|for)|put me down for)(?: for| on)? (?:the )?(.+)$/);
  if (vote) {
    const target = words(vote[1]);
    const hits: Answer[] = [];
    for (const card of open) {
      if (card.kind !== "poll") continue;
      const option = card.options.find((o) => overlap(target, o.label) > 0);
      if (option) hits.push({ do: "vote", cardId: card.id, optionId: option.id });
    }
    return hits.length === 1 ? hits : [];
  }

  return [];
}
