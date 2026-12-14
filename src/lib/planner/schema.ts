import { z } from "zod";

/**
 * A draft is what the planner (AI or rules) proposes. It only holds words:
 * titles, option labels, dates. It never holds ids, votes or member ids.
 * Code turns a draft into real cards in materialize.ts, so the model can't
 * invent a person or write state it shouldn't.
 */

const title = z.string().min(1).max(120);
const items = z.array(z.string().min(1).max(80)).max(12);

/**
 * For cards made from a pasted group chat: what members already said there,
 * in their own words. Only ever a suggestion: materialize keeps it on the card
 * as `fromChat`, and nothing counts until that member confirms it.
 */
export const saidSchema = z.object({
  who: z.string().min(1).max(40).describe("First name of the member who said it"),
  answer: z.string().min(1).max(120).describe("What it answers: an option, a slot, in/maybe/out, an item, drive, an amount"),
  quote: z.string().max(240).describe("Their exact words from the chat"),
});
export type Said = z.infer<typeof saidSchema>;
const said = z.array(saidSchema).max(24).optional();

export const draftSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("poll"),
    title,
    options: items.describe("2 to 8 short option labels"),
    closesAt: z.string().nullable().describe("ISO 8601 date-time when voting closes, or null"),
    said,
  }),
  z.object({
    kind: z.literal("when"),
    title,
    slots: items.describe("2 to 8 candidate dates or times, e.g. 'Sat, Dec 19'"),
    closesAt: z.string().nullable(),
    said,
  }),
  z.object({
    kind: z.literal("wheel"),
    title,
    source: z
      .enum(["members", "going", "custom"])
      .describe("members = everyone in the group, going = people who said yes, custom = use names"),
    names: items.describe("Only used when source is custom. Never put group members here."),
  }),
  z.object({ kind: z.literal("rsvp"), title, said }),
  z.object({
    kind: z.literal("countdown"),
    title,
    at: z.string().describe("ISO 8601 date-time of the event"),
    label: z.string().max(40).nullable(),
  }),
  z.object({ kind: z.literal("bring"), title, items, said }),
  z.object({ kind: z.literal("todos"), title, items, said }),
  z.object({
    kind: z.literal("itinerary"),
    title,
    stops: z
      .array(z.object({ time: z.string().max(20), label: z.string().min(1).max(80) }))
      .max(12),
  }),
  z.object({
    kind: z.literal("split"),
    title,
    expenses: z
      .array(
        z.object({
          label: z.string().min(1).max(60),
          amount: z.number().describe("Amount in dollars"),
          paidBy: z.string().nullable().describe("First name of the member who paid, or null"),
        }),
      )
      .max(12),
  }),
  z.object({ kind: z.literal("note"), title, body: z.string().min(1).max(400) }),
  z.object({ kind: z.literal("question"), title, said }),
  z.object({ kind: z.literal("checkin"), title, days: z.number().int().min(2).max(31) }),
  z.object({ kind: z.literal("photos"), title, prompt: z.string().max(80).nullable() }),
  z.object({
    kind: z.literal("place"),
    title,
    address: z.string().max(160).describe("The place name or street address, exactly as the user said it"),
    note: z.string().max(200).nullable(),
  }),
  z.object({
    kind: z.literal("link"),
    title,
    url: z.string().max(500).describe("The web address the user gave. Never invent one."),
    note: z.string().max(200).nullable(),
  }),
  z.object({ kind: z.literal("rides"), title, said }),
  z.object({ kind: z.literal("chipin"), title, goal: z.number().describe("Amount to collect, in dollars"), said }),
  z.object({
    kind: z.literal("bill"),
    title,
    items: z.array(z.object({ label: z.string().min(1).max(80), amount: z.number() })).max(60),
    extra: z.number().describe("Tax, service and tip together, 0 if none"),
    paidBy: z.string().nullable().describe("First name of the member who paid, or null"),
    place: z.string().max(120).nullable(),
  }),
]);

export const planSchema = z.object({
  plan: z
    .string()
    .max(40)
    .nullable()
    .describe("Short name shared by cards for the same event, e.g. 'Saturday dinner'. Null for a single card."),
  cards: z.array(draftSchema).max(6),
});

export type Draft = z.infer<typeof draftSchema>;
export type DraftKind = Draft["kind"];
export type PlanDraft = z.infer<typeof planSchema>;

/**
 * Something the speaker wants to do on a card that already exists: "I'm in",
 * "vote tacos", "I'll bring drinks". The ids come from the board the browser
 * sent, and the browser checks every one again before acting on it.
 */
export const answerSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("vote"), cardId: z.string(), optionId: z.string() }),
  z.object({ do: z.literal("rsvp"), cardId: z.string(), value: z.enum(["in", "maybe", "out"]) }),
  z.object({ do: z.literal("claim"), cardId: z.string(), itemId: z.string() }),
  z.object({
    do: z.literal("add_item"),
    cardId: z.string(),
    label: z.string().describe("A new thing for a bring list or to-do list"),
    claim: z.boolean().describe("True when the speaker is taking it on themselves"),
  }),
  z.object({ do: z.literal("answer"), cardId: z.string(), text: z.string() }),
  z.object({ do: z.literal("ack"), cardId: z.string() }),
  z.object({ do: z.literal("pledge"), cardId: z.string(), amount: z.number().describe("Dollars") }),

  // Everything else a person can do on the board by tapping, so voice can do it too.
  z.object({ do: z.literal("pick_slots"), cardId: z.string(), slotIds: z.array(z.string()).max(12) }),
  z.object({ do: z.literal("no_slots"), cardId: z.string() }),
  z.object({ do: z.literal("spin"), cardId: z.string() }),
  z.object({ do: z.literal("tick"), cardId: z.string(), itemId: z.string(), done: z.boolean() }),
  z.object({ do: z.literal("release"), cardId: z.string(), itemId: z.string() }),
  z.object({ do: z.literal("expense"), cardId: z.string(), label: z.string(), amount: z.number() }),
  z.object({ do: z.literal("checkin"), cardId: z.string() }),
  z.object({ do: z.literal("offer_ride"), cardId: z.string(), seats: z.number(), from: z.string().nullable() }),
  z.object({ do: z.literal("join_ride"), cardId: z.string(), rideId: z.string() }),
  z.object({ do: z.literal("leave_ride"), cardId: z.string() }),
  z.object({ do: z.literal("close"), cardId: z.string() }),
  z.object({ do: z.literal("pin"), cardId: z.string(), pinned: z.boolean() }),
  z.object({ do: z.literal("remove"), cardId: z.string() }),
  z.object({ do: z.literal("recolor"), cardId: z.string(), color: z.string() }),
  z.object({ do: z.literal("rename"), cardId: z.string(), title: z.string() }),
  z.object({ do: z.literal("add_option"), cardId: z.string(), label: z.string() }),
  z.object({ do: z.literal("move"), cardId: z.string(), to: z.enum(["top", "bottom"]) }),
  z.object({ do: z.literal("focus"), cardId: z.string() }),
  z.object({ do: z.literal("share"), cardId: z.string() }),
  z.object({ do: z.literal("view"), view: z.enum(["board", "list", "plan"]) }),
  z.object({ do: z.literal("currency"), code: z.string() }),
  z.object({ do: z.literal("rename_group"), name: z.string() }),
  z.object({
    do: z.literal("look"),
    bg: z.string().nullable(),
    pattern: z.string().nullable(),
    cards: z.string().nullable(),
  }),
  z.object({ do: z.literal("upi"), upi: z.string() }),
  // A bill: "I had the pad thai", "I paid the bill".
  z.object({ do: z.literal("had"), cardId: z.string(), itemId: z.string() }),
  z.object({ do: z.literal("paid_bill"), cardId: z.string() }),
]);

export type Answer = z.infer<typeof answerSchema>;

/**
 * One block of a reply to a question about the board ("who hasn't answered?").
 * A block only names a view and, at most, which card or plan it is about.
 * Every name, count and amount on screen is read from the live board by the
 * view itself, so a reply can never show a number the model made up.
 */
export const replySchema = z.discriminatedUnion("view", [
  z.object({ view: z.literal("say"), text: z.string().min(1).max(200) }),
  z.object({ view: z.literal("who_is_left"), cardId: z.string().nullable() }),
  z.object({ view: z.literal("tally"), cardId: z.string() }),
  z.object({ view: z.literal("headcount"), cardId: z.string() }),
  z.object({ view: z.literal("settle"), cardId: z.string().nullable() }),
  z.object({ view: z.literal("unclaimed"), cardId: z.string() }),
  z.object({ view: z.literal("agenda"), plan: z.string().nullable() }),
  z.object({ view: z.literal("needs_me") }),
  z.object({ view: z.literal("catch_up") }),
]);

export type ReplyBlock = z.infer<typeof replySchema>;

/** What the model returns: new cards, answers on existing cards, or both. */
export const assistSchema = z.object({
  plan: z.string().nullable().describe("Short name shared by new cards for the same event. Null for a single card or none."),
  cards: z.array(draftSchema).describe("New cards to make. Empty when the speaker is only answering existing cards."),
  answers: z.array(answerSchema).describe("Things to do on existing cards. Empty when the speaker wants new cards."),
});

/** One open card, as told to the model: just enough to match what was said to it. */
export const boardCardSchema = z.object({
  id: z.string().max(40),
  kind: z.string().max(20),
  title: z.string().max(140),
  options: z
    .array(
      z.object({
        id: z.string().max(40),
        label: z.string().max(80),
        taken: z.boolean().optional(),
        /** A to-do that is ticked off, or a ride/slot/item that is the speaker's own. */
        done: z.boolean().optional(),
        mine: z.boolean().optional(),
      }),
    )
    .max(30)
    .optional(),
  /** Decided, finished or past: it can still be pinned, opened, recoloured or removed. */
  closed: z.boolean().optional(),
  pinned: z.boolean().optional(),
});

export type BoardCard = z.infer<typeof boardCardSchema>;

export const planRequestSchema = z.object({
  text: z.string().min(1).max(400),
  /** The user's local date and time in words, e.g. "Sunday, December 13, 2026, 4:45 PM". */
  nowLocal: z.string().max(80),
  /** The user's UTC offset, e.g. "+05:30". */
  utcOffset: z.string().regex(/^[+-]\d{2}:\d{2}$/),
  /** First names only. */
  members: z.array(z.string().max(40)).max(50),
  /** The group's currency code, so the model reads "500" the way the group means it. */
  currency: z.string().max(3).optional(),
  /** The open cards the speaker could be answering. Left out when there are none. */
  board: z.array(boardCardSchema).max(40).optional(),
  /** Names of the plans on the board, e.g. "Lake trip", so a question can be about one. */
  plans: z.array(z.string().max(40)).max(12).optional(),
});

export type PlanRequest = z.infer<typeof planRequestSchema>;

/** A pasted group chat, to turn into a board. */
export const importRequestSchema = z.object({
  chat: z.string().min(20).max(16_000),
  nowLocal: z.string().max(80),
  utcOffset: z.string().regex(/^[+-]\d{2}:\d{2}$/),
  members: z.array(z.string().max(40)).max(50),
  currency: z.string().max(3).optional(),
});
export type ImportRequest = z.infer<typeof importRequestSchema>;

/** A photo of a bill, made small in the browser first. */
export const receiptRequestSchema = z.object({
  image: z
    .string()
    .max(3_000_000)
    .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
  members: z.array(z.string().max(40)).max(50),
  currency: z.string().max(3).optional(),
});
export type ReceiptRequest = z.infer<typeof receiptRequestSchema>;

export interface PlanResponse {
  /** Null means "no AI here, use the rules planner in the browser". */
  plan: PlanDraft | null;
  /** Things to do on existing cards. */
  answers?: Answer[];
  /** Which planner wrote the draft. */
  source: "ai" | "rules";
}
