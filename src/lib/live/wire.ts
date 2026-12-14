import { z } from "zod";
import { isCardColor, isSticker, MAX_STICKERS } from "../look";
import { isCurrency, UPI_ID } from "../money";
import type { Action, ActionBody } from "../reducer";
import type { Group, MemberId } from "../types";

/**
 * What travels between a browser and a shared group. Everything a browser
 * sends is checked against these schemas on the server before it is used, so
 * a broken or hostile client cannot put a malformed card on everyone's board.
 */

/** A group's id is its secret: 22 random letters and digits, about 131 bits. */
export const GROUP_ID = /^[0-9A-Za-z]{22}$/;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const time = z.number().int().min(0).max(1e14);
const label = (max: number) => z.string().min(1).max(max);
const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const few = <T extends z.ZodType>(item: T, max: number) => z.array(item).max(max);
const byMember = <T extends z.ZodType>(value: T) => z.record(id, value);

const option = z.object({ id, label: label(80) });

/** How many photos one action may carry, so a message stays a sensible size. */
export const PHOTOS_PER_ACTION = 3;

/** Photos travel inside the card for now, so they are small images only. */
const photo = z.object({
  id,
  src: z
    .string()
    .max(300_000)
    .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
  caption: z.string().max(120).optional(),
});

/** Only ordinary web links. Nothing that could run code when opened. */
const webAddress = z
  .string()
  .max(500)
  .regex(/^https?:\/\/[^\s<>"']+$/i);

/** Colours and stickers come from a fixed catalogue, never free text. */
const cardColor = z.string().refine(isCardColor);
const stickers = few(z.string().refine(isSticker), MAX_STICKERS);
const look = z.object({
  bg: z.string().max(20).optional(),
  pattern: z.enum(["dots", "grid", "lines", "plain"]).optional(),
  cards: z.enum(["kind", "plan", "plain"]).optional(),
});

const base = {
  id,
  title: label(140),
  plan: z.string().max(80).optional(),
  color: cardColor.optional(),
  stickers: stickers.optional(),
  createdBy: id,
  // What people said in the chat a card was made from. Suggestions only: they never count as answers.
  fromChat: few(z.object({ who: id, answer: label(120), quote: z.string().max(240) }), 40).optional(),
  createdAt: time,
  closesAt: time.optional(),
};

const plainCards = [
  z.object({ ...base, kind: z.literal("poll"), options: few(option, 12).min(2), votes: byMember(id) }),
  z.object({ ...base, kind: z.literal("when"), slots: few(option, 12).min(1), picks: byMember(few(id, 12)) }),
  z.object({ ...base, kind: z.literal("wheel"), names: few(label(60), 24).min(2) }),
  z.object({ ...base, kind: z.literal("rsvp"), responses: byMember(z.enum(["in", "maybe", "out"])) }),
  z.object({ ...base, kind: z.literal("countdown"), at: time, label: z.string().max(80).optional() }),
  z.object({
    ...base,
    kind: z.literal("bring"),
    items: few(z.object({ id, label: label(60), by: id.optional() }), 30),
  }),
  z.object({
    ...base,
    kind: z.literal("todos"),
    items: few(z.object({ id, label: label(80), by: id.optional(), done: z.boolean() }), 30),
  }),
  z.object({
    ...base,
    kind: z.literal("itinerary"),
    stops: few(z.object({ id, time: z.string().max(20), label: label(120) }), 30),
  }),
  z.object({
    ...base,
    kind: z.literal("split"),
    expenses: few(z.object({ id, by: id, label: label(60), cents: z.number().int().min(1).max(100_000_00) }), 60),
  }),
  z.object({ ...base, kind: z.literal("note"), body: z.string().max(400), seenBy: few(id, 60) }),
  z.object({ ...base, kind: z.literal("question"), answers: byMember(z.string().max(280)) }),
  z.object({
    ...base,
    kind: z.literal("checkin"),
    startDay: dayKey,
    days: z.number().int().min(1).max(60),
    checks: byMember(few(dayKey, 60)),
  }),
  z.object({ ...base, kind: z.literal("place"), address: label(160), note: z.string().max(200).optional() }),
  z.object({ ...base, kind: z.literal("link"), url: webAddress, note: z.string().max(200).optional() }),
] as const;

const goalCents = z.number().int().min(1).max(100_000_00);

/**
 * A card as a browser may post it. Server-owned fields (closed, nudged,
 * pinned) are left out on purpose, so they are dropped. Photo walls, rides
 * and chip-ins start empty: people add to them afterwards, one action at a time.
 */
const card = z.discriminatedUnion("kind", [
  ...plainCards,
  z.object({ ...base, kind: z.literal("photos"), prompt: z.string().max(140).optional(), photos: z.array(z.never()).max(0) }),
  z.object({ ...base, kind: z.literal("rides"), rides: z.array(z.never()).max(0) }),
  z.object({ ...base, kind: z.literal("chipin"), goalCents, pledges: z.record(id, z.never()) }),
  // A bill starts with nobody on any item: each person taps what they had.
  z.object({
    ...base,
    kind: z.literal("bill"),
    items: few(z.object({ id, label: label(80), cents: z.number().int().min(0).max(100_000_00), by: z.array(z.never()).max(0) }), 60).min(1),
    extraCents: z.number().int().min(0).max(100_000_00),
    paidBy: id.optional(),
    place: z.string().max(120).optional(),
  }),
]);

const cardId = id;

/** One of the currencies a group can use. */
const currency = z.string().refine(isCurrency);

/** The actions a browser may send. The automations' own actions are not here. */
export const clientAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("member.join"), name: label(40) }),
  z.object({
    type: z.literal("member.upi"),
    // Empty clears it. Anything else has to read like name@bank.
    upi: z.string().max(130).refine((v) => !v.trim() || UPI_ID.test(v.trim())),
  }),
  z.object({
    type: z.literal("group.set"),
    name: label(60).optional(),
    emoji: z.string().min(1).max(16).optional(),
    currency: currency.optional(),
    look: look.optional(),
  }),
  z.object({ type: z.literal("poll.vote"), cardId, optionId: id }),
  z.object({ type: z.literal("poll.close"), cardId }),
  z.object({ type: z.literal("when.toggle"), cardId, slotId: id }),
  z.object({ type: z.literal("when.none"), cardId }),
  z.object({ type: z.literal("when.close"), cardId }),
  z.object({ type: z.literal("wheel.spin"), cardId, result: label(60) }),
  z.object({ type: z.literal("rsvp.set"), cardId, value: z.enum(["in", "maybe", "out"]) }),
  z.object({ type: z.literal("bring.claim"), cardId, itemId: id }),
  z.object({ type: z.literal("bring.add"), cardId, itemId: id, label: label(60) }),
  z.object({ type: z.literal("todos.claim"), cardId, itemId: id }),
  z.object({ type: z.literal("todos.toggle"), cardId, itemId: id }),
  z.object({ type: z.literal("todos.add"), cardId, itemId: id, label: label(80) }),
  z.object({ type: z.literal("split.add"), cardId, expenseId: id, label: label(60), cents: z.number() }),
  z.object({ type: z.literal("note.ack"), cardId }),
  z.object({ type: z.literal("question.answer"), cardId, text: label(280) }),
  z.object({ type: z.literal("checkin.mark"), cardId, day: dayKey }),
  z.object({ type: z.literal("photos.add"), cardId, photos: few(photo, PHOTOS_PER_ACTION).min(1) }),
  z.object({ type: z.literal("rides.offer"), cardId, rideId: id, seats: z.number(), from: z.string().max(60).optional() }),
  z.object({ type: z.literal("rides.cancel"), cardId, rideId: id }),
  z.object({ type: z.literal("rides.join"), cardId, rideId: id }),
  z.object({ type: z.literal("chipin.pledge"), cardId, cents: z.number() }),
  z.object({ type: z.literal("bill.toggle"), cardId, itemId: id }),
  z.object({ type: z.literal("bill.paid"), cardId }),
  z.object({ type: z.literal("card.unsuggest"), cardId }),
  z.object({ type: z.literal("card.move"), cardId, beforeId: id.nullable() }),
  // An edit carries the card's new wording. What people have added (photos,
  // rides, pledges) stays on the server, so the browser sends those empty.
  z.object({ type: z.literal("card.edit"), cardId, card }),
  z.object({ type: z.literal("card.style"), cardId, color: cardColor.nullable().optional(), stickers: stickers.optional() }),
  z.object({ type: z.literal("card.pin"), cardId, pinned: z.boolean() }),
  z.object({ type: z.literal("card.remove"), cardId }),
  z.object({ type: z.literal("cards.post"), cards: few(card, 12).min(1) }),
]) satisfies z.ZodType<ActionBody>;

/** A browser's own secret for one group. It proves who is acting, without an account. */
const memberKey = z.string().regex(/^[0-9a-f]{48}$/);

export const clientMessage = z.discriminatedUnion("t", [
  z.object({ t: z.literal("hello"), key: memberKey }),
  // `body` is checked separately, so a bad action gets a reply instead of a dropped line.
  z.object({ t: z.literal("act"), id, body: z.unknown() }),
]);

export type ClientMessage = z.infer<typeof clientMessage>;

/** Why the server turned an action down. Only "full" is worth telling the person about. */
export type Refusal = "bad" | "outsider" | "full" | "noop" | "dup" | "slow";

export type ServerMessage =
  | { t: "welcome"; me: MemberId; group: Group }
  | { t: "did"; id?: string; action: Action }
  | { t: "no"; id: string; why: Refusal };

export const newGroup = z.object({
  name: label(60),
  emoji: z.string().min(1).max(16),
  currency: currency.optional(),
});

/** Close codes the server uses on purpose. */
export const CLOSE = {
  /** The link does not lead to a group. Do not retry. */
  missing: 4404,
  /** Too many browsers are connected to this group. */
  busy: 4429,
} as const;
