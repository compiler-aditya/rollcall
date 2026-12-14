import { moveBefore } from "./grid";
import { cleanLook, cleanStickers, isCardColor, sameLook, type BoardLook } from "./look";
import { isCurrency, UPI_ID } from "./money";
import { checkinDays, isClosed, MAX_PINNED, pollLeaders } from "./selectors";
import type { Card, Group, LogEntry, MemberId, Photo, RsvpValue } from "./types";

/** The automations act as this "member". */
export const SYSTEM: MemberId = "system";

export const MAX_MEMBERS = 50;

/** Avatar colours, handed out in the order people join. */
export const MEMBER_COLORS = ["#4a3728", "#b8234f", "#1e7b74", "#2b4bee", "#1d6a80", "#c98a12"];

/**
 * Everything that can happen to a group. The reducer is pure and checks every
 * write, so a bad or stale action is ignored instead of corrupting the board.
 * New ids always come in on the action, never from inside the reducer.
 */
export type ActionBody =
  | { type: "poll.vote"; cardId: string; optionId: string }
  | { type: "poll.close"; cardId: string }
  | { type: "when.toggle"; cardId: string; slotId: string }
  | { type: "when.none"; cardId: string }
  | { type: "when.close"; cardId: string }
  | { type: "wheel.spin"; cardId: string; result: string }
  | { type: "rsvp.set"; cardId: string; value: RsvpValue }
  | { type: "bring.claim"; cardId: string; itemId: string }
  | { type: "bring.add"; cardId: string; itemId: string; label: string }
  | { type: "todos.claim"; cardId: string; itemId: string }
  | { type: "todos.toggle"; cardId: string; itemId: string }
  | { type: "todos.add"; cardId: string; itemId: string; label: string }
  | { type: "split.add"; cardId: string; expenseId: string; label: string; cents: number }
  | { type: "note.ack"; cardId: string }
  | { type: "question.answer"; cardId: string; text: string }
  | { type: "checkin.mark"; cardId: string; day: string }
  | { type: "photos.add"; cardId: string; photos: Omit<Photo, "by">[] }
  | { type: "rides.offer"; cardId: string; rideId: string; seats: number; from?: string }
  | { type: "rides.cancel"; cardId: string; rideId: string }
  | { type: "rides.join"; cardId: string; rideId: string }
  | { type: "chipin.pledge"; cardId: string; cents: number }
  /** "I had this" on a bill. Again takes it back. Shared items are split between everyone on them. */
  | { type: "bill.toggle"; cardId: string; itemId: string }
  /** "I paid the bill." Again takes it back. */
  | { type: "bill.paid"; cardId: string }
  /** "That's not what I meant": drop what the chat suggested for you on this card. */
  | { type: "card.unsuggest"; cardId: string }
  /** Put a card just before another one, or last when `beforeId` is null. */
  | { type: "card.move"; cardId: string; beforeId: string | null }
  /** Change what a card says. `card` carries the new wording; answers are kept. */
  | { type: "card.edit"; cardId: string; card: Card }
  /** Dress a card. `color: null` goes back to the board's default. Only the fields given change. */
  | { type: "card.style"; cardId: string; color?: string | null; stickers?: string[] }
  | { type: "card.pin"; cardId: string; pinned: boolean }
  | { type: "card.remove"; cardId: string }
  | { type: "card.nudged"; cardId: string }
  | { type: "card.reminded"; cardId: string }
  | { type: "cards.post"; cards: Card[] }
  | { type: "member.join"; name: string }
  /** Set or clear (with "") your own UPI ID. */
  | { type: "member.upi"; upi: string }
  /** Rename the group, change its icon, its currency or the board's look. Only the fields given change. */
  | { type: "group.set"; name?: string; emoji?: string; currency?: string; look?: BoardLook }
  | { type: "log.add"; entries: LogEntry[] };

export type Action = ActionBody & { actor: MemberId; at: number };

function update<K extends Card["kind"]>(
  group: Group,
  cardId: string,
  kind: K | null,
  fn: (card: Extract<Card, { kind: K }>) => Card | null,
): Group {
  let changed = false;
  const cards = group.cards.map((card) => {
    if (card.id !== cardId) return card;
    if (kind !== null && card.kind !== kind) return card;
    const next = fn(card as Extract<Card, { kind: K }>);
    if (!next || next === card) return card;
    changed = true;
    return next;
  });
  return changed ? { ...group, cards } : group;
}

const clean = (s: string, max = 120) => s.trim().replace(/\s+/g, " ").slice(0, max);

/**
 * Apply an edit. Only the wording comes from `next`. Everything people have
 * already done (votes, claims, answers) stays with the card, and is dropped
 * only where the thing it pointed at is gone.
 */
function revise(card: Card, next: Card, actor: MemberId): Card | null {
  const plan = next.plan ? clean(next.plan, 40) || undefined : undefined;
  const revised = reword(card, next, actor);
  // Nothing else changed, but the card may have been moved to another plan.
  if (!revised) return card.kind === next.kind && plan !== card.plan && canReword(card) ? { ...card, plan } : null;
  return { ...revised, plan };
}

/** A decided card is a record of what happened. */
function canReword(card: Card): boolean {
  if (card.kind === "poll" || card.kind === "when") return !isClosed(card);
  return card.kind !== "wheel" || card.result === undefined;
}

function reword(card: Card, next: Card, actor: MemberId): Card | null {
  const title = clean(next.title, 100);
  if (!title || card.kind !== next.kind) return null;
  const keep = <T>(record: Record<MemberId, T>, ok: (value: T) => boolean): Record<MemberId, T> =>
    Object.fromEntries(Object.entries(record).filter(([, value]) => ok(value)));

  switch (card.kind) {
    case "poll": {
      if (next.kind !== "poll" || isClosed(card) || next.options.length < 2) return null;
      const ids = new Set(next.options.map((o) => o.id));
      return { ...card, title, options: next.options, votes: keep(card.votes, (id) => ids.has(id)) };
    }
    case "when": {
      if (next.kind !== "when" || isClosed(card) || next.slots.length < 1) return null;
      const ids = new Set(next.slots.map((o) => o.id));
      const picks = Object.fromEntries(
        Object.entries(card.picks).map(([member, mine]) => [member, mine.filter((id) => ids.has(id))]),
      );
      return { ...card, title, slots: next.slots, picks };
    }
    case "wheel":
      if (next.kind !== "wheel" || card.result !== undefined || next.names.length < 2) return null;
      return { ...card, title, names: next.names };
    case "countdown":
      if (next.kind !== "countdown") return null;
      return { ...card, title, at: next.at, label: next.label, remindedAt: next.at === card.at ? card.remindedAt : undefined };
    case "bring": {
      if (next.kind !== "bring") return null;
      const before = new Map(card.items.map((i) => [i.id, i]));
      return { ...card, title, items: next.items.map((i) => ({ id: i.id, label: i.label, by: before.get(i.id)?.by })) };
    }
    case "todos": {
      if (next.kind !== "todos") return null;
      const before = new Map(card.items.map((i) => [i.id, i]));
      return {
        ...card,
        title,
        items: next.items.map((i) => ({
          id: i.id,
          label: i.label,
          by: before.get(i.id)?.by,
          done: before.get(i.id)?.done ?? false,
        })),
      };
    }
    case "itinerary":
      if (next.kind !== "itinerary") return null;
      return { ...card, title, stops: next.stops };
    case "note": {
      if (next.kind !== "note") return null;
      const body = clean(next.body, 400);
      if (!body) return null;
      // A changed note is a new note: everyone but the editor needs to see it again.
      return { ...card, title, body, seenBy: body === card.body ? card.seenBy : [actor] };
    }
    case "checkin":
      if (next.kind !== "checkin") return null;
      return { ...card, title, days: Math.min(60, Math.max(card.days, Math.round(next.days))) };
    case "photos":
      if (next.kind !== "photos") return null;
      return { ...card, title, prompt: next.prompt };
    case "place": {
      if (next.kind !== "place") return null;
      const address = clean(next.address, 160);
      if (!address) return null;
      return { ...card, title, address, note: next.note ? clean(next.note, 200) || undefined : undefined };
    }
    case "link":
      if (next.kind !== "link") return null;
      return { ...card, title, url: next.url, note: next.note ? clean(next.note, 200) || undefined : undefined };
    case "chipin": {
      if (next.kind !== "chipin") return null;
      const goalCents = Math.round(next.goalCents);
      if (!Number.isFinite(goalCents) || goalCents < 1 || goalCents > 100_000_00) return null;
      return { ...card, title, goalCents };
    }
    case "bill": {
      if (next.kind !== "bill" || next.items.length < 1) return null;
      const before = new Map(card.items.map((i) => [i.id, i]));
      const extraCents = Math.round(next.extraCents);
      if (!Number.isFinite(extraCents) || extraCents < 0 || extraCents > 100_000_00) return null;
      return {
        ...card,
        title,
        items: next.items.map((i) => ({ id: i.id, label: i.label, cents: i.cents, by: before.get(i.id)?.by ?? [] })),
        extraCents,
        place: next.place ? clean(next.place, 120) || undefined : undefined,
      };
    }
    case "rsvp":
    case "question":
    case "split":
    case "rides":
      return card.title === title ? null : { ...card, title };
  }
}

/** Actions that are someone answering a card. Answering replaces what the chat suggested for them. */
const ANSWERS = new Set<ActionBody["type"]>([
  "poll.vote", "when.toggle", "when.none", "rsvp.set", "bring.claim", "todos.claim", "todos.toggle",
  "question.answer", "rides.offer", "rides.join", "chipin.pledge", "bill.toggle", "note.ack", "checkin.mark",
]);

export function reduce(group: Group, action: Action): Group {
  const next = apply(group, action);
  if (next === group || !ANSWERS.has(action.type) || !("cardId" in action)) return next;
  return update(next, action.cardId, null, (card) => {
    if (!card.fromChat?.some((s) => s.who === action.actor)) return null;
    const left = card.fromChat.filter((s) => s.who !== action.actor);
    return { ...card, fromChat: left.length ? left : undefined };
  });
}

function apply(group: Group, action: Action): Group {
  const { actor, at } = action;

  switch (action.type) {
    case "poll.vote":
      return update(group, action.cardId, "poll", (card) => {
        if (isClosed(card)) return null;
        if (!card.options.some((o) => o.id === action.optionId)) return null;
        const votes = { ...card.votes };
        // Tapping your current choice takes the vote back.
        if (votes[actor] === action.optionId) delete votes[actor];
        else votes[actor] = action.optionId;
        return { ...card, votes };
      });

    case "poll.close":
      return update(group, action.cardId, "poll", (card) => {
        if (isClosed(card)) return null;
        const leaders = pollLeaders(card);
        return {
          ...card,
          closedAt: at,
          winnerId: leaders.length === 1 ? leaders[0].id : undefined,
        };
      });

    case "when.toggle":
      return update(group, action.cardId, "when", (card) => {
        if (isClosed(card)) return null;
        if (!card.slots.some((s) => s.id === action.slotId)) return null;
        const mine = card.picks[actor] ?? [];
        const next = mine.includes(action.slotId)
          ? mine.filter((id) => id !== action.slotId)
          : [...mine, action.slotId];
        return { ...card, picks: { ...card.picks, [actor]: next } };
      });

    case "when.none":
      return update(group, action.cardId, "when", (card) => {
        if (isClosed(card)) return null;
        return { ...card, picks: { ...card.picks, [actor]: [] } };
      });

    case "when.close":
      return update(group, action.cardId, "when", (card) =>
        isClosed(card) ? null : { ...card, closedAt: at },
      );

    case "wheel.spin":
      return update(group, action.cardId, "wheel", (card) => {
        if (card.result !== undefined) return null;
        if (!card.names.includes(action.result)) return null;
        return { ...card, result: action.result, spunBy: actor, closedAt: at };
      });

    case "rsvp.set":
      return update(group, action.cardId, "rsvp", (card) => {
        const responses = { ...card.responses };
        if (responses[actor] === action.value) delete responses[actor];
        else responses[actor] = action.value;
        return { ...card, responses };
      });

    case "bring.claim":
      return update(group, action.cardId, "bring", (card) => {
        const item = card.items.find((i) => i.id === action.itemId);
        // You can claim a free item or give back your own, never take someone else's.
        if (!item || (item.by && item.by !== actor)) return null;
        return {
          ...card,
          items: card.items.map((i) =>
            i.id === item.id ? { ...i, by: i.by ? undefined : actor } : i,
          ),
        };
      });

    case "bring.add":
      return update(group, action.cardId, "bring", (card) => {
        const label = clean(action.label, 60);
        if (!label || card.items.length >= 30) return null;
        return { ...card, items: [...card.items, { id: action.itemId, label }] };
      });

    case "todos.claim":
      return update(group, action.cardId, "todos", (card) => {
        const item = card.items.find((i) => i.id === action.itemId);
        if (!item || item.done || (item.by && item.by !== actor)) return null;
        return {
          ...card,
          items: card.items.map((i) =>
            i.id === item.id ? { ...i, by: i.by ? undefined : actor } : i,
          ),
        };
      });

    case "todos.toggle":
      return update(group, action.cardId, "todos", (card) => {
        const item = card.items.find((i) => i.id === action.itemId);
        if (!item) return null;
        return {
          ...card,
          items: card.items.map((i) =>
            // Ticking an unclaimed to-do also puts your name on it.
            i.id === item.id ? { ...i, done: !i.done, by: i.by ?? actor } : i,
          ),
        };
      });

    case "todos.add":
      return update(group, action.cardId, "todos", (card) => {
        const label = clean(action.label, 80);
        if (!label || card.items.length >= 30) return null;
        return {
          ...card,
          items: [...card.items, { id: action.itemId, label, done: false }],
        };
      });

    case "split.add":
      return update(group, action.cardId, "split", (card) => {
        const label = clean(action.label, 60);
        const cents = Math.round(action.cents);
        if (!label || !Number.isFinite(cents) || cents <= 0 || cents > 100_000_00) return null;
        return {
          ...card,
          expenses: [...card.expenses, { id: action.expenseId, by: actor, label, cents }],
        };
      });

    case "note.ack":
      return update(group, action.cardId, "note", (card) =>
        card.seenBy.includes(actor) ? null : { ...card, seenBy: [...card.seenBy, actor] },
      );

    case "question.answer":
      return update(group, action.cardId, "question", (card) => {
        const text = clean(action.text, 280);
        if (!text) return null;
        return { ...card, answers: { ...card.answers, [actor]: text } };
      });

    case "checkin.mark":
      return update(group, action.cardId, "checkin", (card) => {
        if (!checkinDays(card).includes(action.day)) return null;
        const mine = card.checks[actor] ?? [];
        if (mine.includes(action.day)) return null;
        return { ...card, checks: { ...card.checks, [actor]: [...mine, action.day] } };
      });

    case "photos.add":
      return update(group, action.cardId, "photos", (card) => {
        if (action.photos.length === 0) return null;
        const added = action.photos.map((p) => ({ ...p, by: actor }));
        return { ...card, photos: [...card.photos, ...added].slice(0, 60) };
      });

    case "card.pin": {
      if (action.pinned && group.cards.filter((c) => c.pinned).length >= MAX_PINNED) return group;
      return update(group, action.cardId, null, (card) =>
        Boolean(card.pinned) === action.pinned ? null : { ...card, pinned: action.pinned },
      );
    }

    case "card.style":
      return update(group, action.cardId, null, (card) => {
        const color =
          action.color === undefined ? card.color : isCardColor(action.color) ? action.color : undefined;
        const stickers = action.stickers === undefined ? (card.stickers ?? []) : cleanStickers(action.stickers);
        const before = card.stickers ?? [];
        if (color === card.color && stickers.length === before.length && stickers.every((s, i) => s === before[i])) {
          return null;
        }
        return { ...card, color, stickers: stickers.length ? stickers : undefined };
      });

    case "rides.offer":
      return update(group, action.cardId, "rides", (card) => {
        const seats = Math.round(action.seats);
        if (!Number.isFinite(seats) || seats < 1 || seats > 8) return null;
        const from = action.from ? clean(action.from, 60) || undefined : undefined;
        const mine = card.rides.find((r) => r.driver === actor);
        if (mine) {
          // Offering again changes your ride. Riders past the new seat count lose their seat.
          return {
            ...card,
            rides: card.rides.map((r) =>
              r === mine ? { ...r, seats, from, riders: r.riders.slice(0, seats) } : r,
            ),
          };
        }
        if (card.rides.length >= 12) return null;
        // A driver isn't a passenger in someone else's car.
        const rides = card.rides.map((r) =>
          r.riders.includes(actor) ? { ...r, riders: r.riders.filter((m) => m !== actor) } : r,
        );
        return { ...card, rides: [...rides, { id: action.rideId, driver: actor, seats, from, riders: [] }] };
      });

    case "rides.cancel":
      return update(group, action.cardId, "rides", (card) => {
        const ride = card.rides.find((r) => r.id === action.rideId);
        if (!ride || ride.driver !== actor) return null;
        return { ...card, rides: card.rides.filter((r) => r !== ride) };
      });

    case "rides.join":
      return update(group, action.cardId, "rides", (card) => {
        const ride = card.rides.find((r) => r.id === action.rideId);
        if (!ride || ride.driver === actor) return null;
        // Tapping your own seat gives it back.
        if (ride.riders.includes(actor)) {
          return {
            ...card,
            rides: card.rides.map((r) => (r === ride ? { ...r, riders: r.riders.filter((m) => m !== actor) } : r)),
          };
        }
        if (ride.riders.length >= ride.seats) return null;
        if (card.rides.some((r) => r.driver === actor)) return null;
        // One seat per person: taking this one gives up any other.
        return {
          ...card,
          rides: card.rides.map((r) =>
            r === ride
              ? { ...r, riders: [...r.riders, actor] }
              : r.riders.includes(actor)
                ? { ...r, riders: r.riders.filter((m) => m !== actor) }
                : r,
          ),
        };
      });

    case "chipin.pledge":
      return update(group, action.cardId, "chipin", (card) => {
        const cents = Math.round(action.cents);
        if (!Number.isFinite(cents) || cents < 0 || cents > 100_000_00) return null;
        const pledges = { ...card.pledges };
        if (cents === 0) {
          if (pledges[actor] === undefined) return null;
          delete pledges[actor];
        } else {
          if (pledges[actor] === cents) return null;
          pledges[actor] = cents;
        }
        return { ...card, pledges };
      });

    case "bill.toggle":
      return update(group, action.cardId, "bill", (card) => {
        const item = card.items.find((i) => i.id === action.itemId);
        if (!item) return null;
        const mine = item.by.includes(actor);
        return {
          ...card,
          items: card.items.map((i) =>
            i.id === item.id ? { ...i, by: mine ? i.by.filter((m) => m !== actor) : [...i.by, actor] } : i,
          ),
        };
      });

    case "bill.paid":
      return update(group, action.cardId, "bill", (card) => ({ ...card, paidBy: card.paidBy === actor ? undefined : actor }));

    case "card.unsuggest":
      return update(group, action.cardId, null, (card) => {
        const all = card.fromChat ?? [];
        const left = all.filter((s) => s.who !== actor);
        if (left.length === all.length) return null;
        return { ...card, fromChat: left.length ? left : undefined };
      });

    case "card.move": {
      const cards = moveBefore(group.cards, action.cardId, action.beforeId);
      return cards === group.cards ? group : { ...group, cards };
    }

    case "card.edit":
      if (action.card.id !== action.cardId) return group;
      return update(group, action.cardId, null, (card) => revise(card, action.card, actor));

    case "card.remove": {
      const cards = group.cards.filter((c) => c.id !== action.cardId);
      return cards.length === group.cards.length ? group : { ...group, cards };
    }

    case "card.nudged":
      return update(group, action.cardId, null, (card) => ({ ...card, nudgedAt: at }));

    case "card.reminded":
      return update(group, action.cardId, null, (card) => ({ ...card, remindedAt: at }));

    case "cards.post": {
      const existing = new Set(group.cards.map((c) => c.id));
      const fresh = action.cards.filter((c) => !existing.has(c.id));
      return fresh.length ? { ...group, cards: [...fresh, ...group.cards] } : group;
    }

    case "member.join": {
      // Joining adds you to the group. Sending it again changes your name.
      const name = clean(action.name, 40);
      if (!name || actor === SYSTEM) return group;
      const short = name.split(" ")[0].slice(0, 16);
      const existing = group.members.find((m) => m.id === actor);
      if (existing) {
        if (existing.name === name) return group;
        return {
          ...group,
          members: group.members.map((m) => (m.id === actor ? { ...m, name, short } : m)),
        };
      }
      if (group.members.length >= MAX_MEMBERS) return group;
      const color = MEMBER_COLORS[group.members.length % MEMBER_COLORS.length];
      return { ...group, members: [...group.members, { id: actor, name, short, color }] };
    }

    case "member.upi": {
      const upi = action.upi.trim();
      if (upi && !UPI_ID.test(upi)) return group;
      const mine = group.members.find((m) => m.id === actor);
      if (!mine || (mine.upi ?? "") === upi) return group;
      return {
        ...group,
        members: group.members.map((m) => (m.id === actor ? { ...m, upi: upi || undefined } : m)),
      };
    }

    case "group.set": {
      const name = action.name === undefined ? group.name : clean(action.name, 60) || group.name;
      const emoji = action.emoji === undefined ? group.emoji : action.emoji.trim().slice(0, 16) || group.emoji;
      const currency = isCurrency(action.currency) ? action.currency : group.currency;
      const look = action.look === undefined || sameLook(action.look, group.look) ? group.look : cleanLook(action.look);
      if (name === group.name && emoji === group.emoji && currency === group.currency && look === group.look) return group;
      return { ...group, name, emoji, currency, look };
    }

    case "log.add":
      return action.entries.length
        ? { ...group, log: [...action.entries, ...group.log].slice(0, 200) }
        : group;
  }
}

export function reduceAll(group: Group, actions: Action[]): Group {
  return actions.reduce(reduce, group);
}
