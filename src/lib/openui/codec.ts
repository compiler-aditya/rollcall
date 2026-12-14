import {
  answerSchema,
  draftSchema,
  replySchema,
  type Answer,
  type Draft,
  type PlanDraft,
  type ReplyBlock,
} from "../planner/schema";
import { createPlanParser } from "./spec";

/**
 * The bridge between OpenUI Lang and the app's own drafts.
 *
 * Every planner speaks OpenUI Lang: the model writes it, and the built-in
 * rules planner's result is written out as it too (planToOpenUI), so one
 * pipeline draws both. readPlan turns a program, even a half-received one,
 * back into drafts. Each card is checked against the app's schema, and a
 * card that fails is dropped on its own: the rest of the plan still stands.
 *
 * A draft only ever holds words. Ids, votes and people are decided by code
 * in planner/materialize.ts and planner/answers.ts, never by the model.
 */

type Props = Record<string, unknown>;
interface Element {
  type: "element";
  typeName: string;
  props: Props;
  partial?: boolean;
  statementId?: string;
}

const isElement = (value: unknown): value is Element =>
  typeof value === "object" && value !== null && (value as Element).type === "element";

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
const textOrNull = (value: unknown, max: number): string | null => text(value, max) || null;
const list = (value: unknown, max = 12, maxLen = 80): string[] =>
  Array.isArray(value)
    ? value.map((v) => text(v, maxLen)).filter(Boolean).slice(0, max)
    : [];
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : NaN);

/** OpenUI component name for each kind of card. */
export const COMPONENT_OF: Record<Draft["kind"], string> = {
  poll: "Poll",
  when: "When",
  wheel: "Wheel",
  rsvp: "WhosIn",
  countdown: "Countdown",
  bring: "BringList",
  todos: "Todos",
  itinerary: "Itinerary",
  split: "SplitCosts",
  chipin: "ChipIn",
  rides: "Rides",
  place: "Place",
  link: "LinkCard",
  note: "Note",
  question: "Question",
  checkin: "CheckIn",
  photos: "PhotoWall",
  bill: "Bill",
};

/** What members already said in a pasted chat, from a card's Said entries. */
function saidOf(value: unknown): Array<{ who: string; answer: string; quote: string }> | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value
    .filter(isElement)
    .filter((s) => s.typeName === "Said")
    .map((s) => ({ who: text(s.props.who, 40), answer: text(s.props.answer, 120), quote: text(s.props.quote, 240) }))
    .filter((s) => s.who && s.answer)
    .slice(0, 24);
  return out.length ? out : undefined;
}

/** One parsed card element as a draft, or null if it does not hold up. */
function toDraft(el: Element): Draft | null {
  const p = el.props;
  const title = text(p.title, 120);
  let candidate: unknown;
  switch (el.typeName) {
    case "Poll":
      candidate = { kind: "poll", title, options: list(p.options), closesAt: textOrNull(p.closesAt, 40), said: saidOf(p.said) };
      break;
    case "When":
      candidate = { kind: "when", title, slots: list(p.slots), closesAt: textOrNull(p.closesAt, 40), said: saidOf(p.said) };
      break;
    case "Wheel":
      candidate = { kind: "wheel", title, source: p.source, names: list(p.names) };
      break;
    case "WhosIn":
      candidate = { kind: "rsvp", title, said: saidOf(p.said) };
      break;
    case "Countdown":
      candidate = { kind: "countdown", title, at: text(p.at, 40), label: textOrNull(p.label, 40) };
      break;
    case "BringList":
      candidate = { kind: "bring", title, items: list(p.items), said: saidOf(p.said) };
      break;
    case "Todos":
      candidate = { kind: "todos", title, items: list(p.items), said: saidOf(p.said) };
      break;
    case "Itinerary":
      candidate = {
        kind: "itinerary",
        title,
        stops: (Array.isArray(p.stops) ? p.stops : [])
          .filter(isElement)
          .map((s) => ({ time: text(s.props.time, 20), label: text(s.props.label, 80) }))
          .filter((s) => s.label)
          .slice(0, 12),
      };
      break;
    case "SplitCosts":
      candidate = {
        kind: "split",
        title,
        expenses: (Array.isArray(p.expenses) ? p.expenses : [])
          .filter(isElement)
          .map((e) => ({
            label: text(e.props.label, 60),
            amount: num(e.props.amount),
            paidBy: textOrNull(e.props.paidBy, 40),
          }))
          .filter((e) => e.label && Number.isFinite(e.amount))
          .slice(0, 12),
      };
      break;
    case "ChipIn":
      candidate = { kind: "chipin", title, goal: num(p.goal), said: saidOf(p.said) };
      break;
    case "Rides":
      candidate = { kind: "rides", title, said: saidOf(p.said) };
      break;
    case "Bill": {
      const items = (Array.isArray(p.items) ? p.items : [])
        .filter(isElement)
        .map((l) => ({ label: text(l.props.label, 80), amount: num(l.props.amount) }))
        .filter((l) => l.label && Number.isFinite(l.amount))
        .slice(0, 60);
      // Models read printed numbers better than they add them up: with a printed
      // total, tax and tip are whatever the total has on top of the items.
      const subtotal = items.reduce((sum, l) => sum + Math.round(l.amount * 100), 0);
      const total = num(p.total);
      const fromTotal = Number.isFinite(total) && Math.round(total * 100) >= subtotal ? (Math.round(total * 100) - subtotal) / 100 : NaN;
      const extra = Number.isFinite(fromTotal) ? fromTotal : Number.isFinite(num(p.extra)) ? num(p.extra) : 0;
      candidate = { kind: "bill", title, items, extra, paidBy: textOrNull(p.paidBy, 40), place: textOrNull(p.place, 120) };
      break;
    }
    case "Place":
      candidate = { kind: "place", title, address: text(p.address, 160), note: textOrNull(p.note, 200) };
      break;
    case "LinkCard":
      candidate = { kind: "link", title, url: text(p.url, 500), note: textOrNull(p.note, 200) };
      break;
    case "Note":
      candidate = { kind: "note", title, body: text(p.body, 400) };
      break;
    case "Question":
      candidate = { kind: "question", title, said: saidOf(p.said) };
      break;
    case "CheckIn":
      candidate = { kind: "checkin", title, days: Math.round(num(p.days)) };
      break;
    case "PhotoWall":
      candidate = { kind: "photos", title, prompt: textOrNull(p.prompt, 80) };
      break;
    default:
      return null;
  }
  const checked = draftSchema.safeParse(candidate);
  return checked.success ? checked.data : null;
}

function toAnswer(el: Element): Answer | null {
  const p = el.props;
  const cardId = text(p.cardId, 60);
  let candidate: unknown;
  switch (el.typeName) {
    case "Vote":
      candidate = { do: "vote", cardId, optionId: text(p.optionId, 60) };
      break;
    case "Rsvp":
      candidate = { do: "rsvp", cardId, value: p.value };
      break;
    case "Claim":
      candidate = { do: "claim", cardId, itemId: text(p.itemId, 60) };
      break;
    case "AddItem":
      candidate = { do: "add_item", cardId, label: text(p.label, 80), claim: p.claim === true };
      break;
    case "Reply":
      candidate = { do: "answer", cardId, text: text(p.text, 400) };
      break;
    case "Ack":
      candidate = { do: "ack", cardId };
      break;
    case "Pledge":
      candidate = { do: "pledge", cardId, amount: num(p.amount) };
      break;
    case "PickSlots":
      candidate = { do: "pick_slots", cardId, slotIds: list(p.slotIds, 12, 60) };
      break;
    case "NoSlots":
      candidate = { do: "no_slots", cardId };
      break;
    case "Spin":
      candidate = { do: "spin", cardId };
      break;
    case "Tick":
      candidate = { do: "tick", cardId, itemId: text(p.itemId, 60), done: p.done !== false };
      break;
    case "Release":
      candidate = { do: "release", cardId, itemId: text(p.itemId, 60) };
      break;
    case "AddExpense":
      candidate = { do: "expense", cardId, label: text(p.label, 60), amount: num(p.amount) };
      break;
    case "MarkCheckIn":
      candidate = { do: "checkin", cardId };
      break;
    case "OfferRide":
      candidate = { do: "offer_ride", cardId, seats: Number.isFinite(num(p.seats)) ? num(p.seats) : 3, from: textOrNull(p.from, 60) };
      break;
    case "JoinRide":
      candidate = { do: "join_ride", cardId, rideId: text(p.rideId, 60) };
      break;
    case "LeaveRide":
      candidate = { do: "leave_ride", cardId };
      break;
    case "CloseCard":
      candidate = { do: "close", cardId };
      break;
    case "Pin":
      candidate = { do: "pin", cardId, pinned: p.pinned !== false };
      break;
    case "RemoveCard":
      candidate = { do: "remove", cardId };
      break;
    case "Recolor":
      candidate = { do: "recolor", cardId, color: text(p.color, 20) };
      break;
    case "Rename":
      candidate = { do: "rename", cardId, title: text(p.title, 100) };
      break;
    case "AddOption":
      candidate = { do: "add_option", cardId, label: text(p.label, 60) };
      break;
    case "MoveCard":
      candidate = { do: "move", cardId, to: p.to };
      break;
    case "FocusCard":
      candidate = { do: "focus", cardId };
      break;
    case "ShareCard":
      candidate = { do: "share", cardId };
      break;
    // Board-wide commands name no card.
    case "ShowView":
      return parsed({ do: "view", view: p.view });
    case "SetCurrency":
      return parsed({ do: "currency", code: text(p.code, 3) });
    case "RenameGroup":
      return parsed({ do: "rename_group", name: text(p.name, 60) });
    case "SetLook":
      return parsed({
        do: "look",
        bg: textOrNull(p.bg, 20),
        pattern: textOrNull(p.pattern, 20),
        cards: textOrNull(p.cards, 20),
      });
    case "SetUpi":
      return parsed({ do: "upi", upi: text(p.upi, 120) });
    case "HadItem":
      candidate = { do: "had", cardId, itemId: text(p.itemId, 60) };
      break;
    case "PaidBill":
      candidate = { do: "paid_bill", cardId };
      break;
    default:
      return null;
  }
  const checked = answerSchema.safeParse(candidate);
  return checked.success && cardId ? checked.data : null;
}

function parsed(candidate: unknown): Answer | null {
  const checked = answerSchema.safeParse(candidate);
  return checked.success ? checked.data : null;
}

function toReply(el: Element): ReplyBlock | null {
  const p = el.props;
  const cardId = textOrNull(p.cardId, 60);
  let candidate: unknown;
  switch (el.typeName) {
    case "Say":
      candidate = { view: "say", text: text(p.text, 200) };
      break;
    case "WhoIsLeft":
      candidate = { view: "who_is_left", cardId };
      break;
    case "Tally":
      candidate = { view: "tally", cardId };
      break;
    case "Headcount":
      candidate = { view: "headcount", cardId };
      break;
    case "Settle":
      candidate = { view: "settle", cardId };
      break;
    case "Unclaimed":
      candidate = { view: "unclaimed", cardId };
      break;
    case "Agenda":
      candidate = { view: "agenda", plan: textOrNull(p.plan, 40) };
      break;
    case "NeedsMe":
      candidate = { view: "needs_me" };
      break;
    case "CatchUp":
      candidate = { view: "catch_up" };
      break;
    default:
      return null;
  }
  const checked = replySchema.safeParse(candidate);
  return checked.success ? checked.data : null;
}

export interface ReadPlan {
  plan: PlanDraft;
  answers: Answer[];
  /** Views that answer a question about the board. Empty when the speaker was not asking. */
  reply: ReplyBlock[];
  /** Cards the first line promised that have not arrived yet (only while streaming). */
  pending: number;
  /** Cards or answers that arrived but did not hold up, and were left out. */
  dropped: number;
  /** True when the program has a usable root. */
  ok: boolean;
}

const EMPTY: ReadPlan = { plan: { plan: null, cards: [] }, answers: [], reply: [], pending: 0, dropped: 0, ok: false };

/** Strip a markdown fence if a model wrapped its answer in one. */
export function unfence(raw: string): string {
  const m = raw.match(/```(?:openui-lang|openui|text)?\s*\n([\s\S]*?)(?:```|$)/i);
  return (m ? m[1] : raw).trim();
}

/**
 * Read an OpenUI Lang program into drafts. Safe on a half-received program:
 * cards that have fully arrived are returned, the rest are counted as pending.
 */
export function readPlan(program: string): ReadPlan {
  const source = unfence(program);
  if (!source) return EMPTY;
  let result;
  try {
    result = createPlanParser().parse(source);
  } catch {
    return EMPTY;
  }
  const root = result.root as Element | null;
  if (!root || root.typeName !== "Plan") return EMPTY;

  const rawCards = Array.isArray(root.props.cards) ? root.props.cards.filter(isElement) : [];
  const rawAnswers = Array.isArray(root.props.answers) ? root.props.answers.filter(isElement) : [];

  const cards: Draft[] = [];
  let dropped = 0;
  for (const el of rawCards) {
    const draft = toDraft(el);
    if (draft) cards.push(draft);
    else dropped += 1;
  }
  const answers: Answer[] = [];
  for (const el of rawAnswers) {
    const answer = toAnswer(el);
    if (answer) answers.push(answer);
    else dropped += 1;
  }

  const reply: ReplyBlock[] = [];
  for (const el of Array.isArray(root.props.reply) ? root.props.reply.filter(isElement) : []) {
    const block = toReply(el);
    if (block) reply.push(block);
    else dropped += 1;
  }

  return {
    plan: { plan: textOrNull(root.props.name, 40), cards: cards.slice(0, 6) },
    answers: answers.slice(0, 10),
    reply: reply.slice(0, 5),
    pending: (result.meta?.unresolved ?? []).length,
    dropped,
    ok: true,
  };
}

// ---------- writing OpenUI Lang ----------

const q = (value: string) => JSON.stringify(value);
const qn = (value: string | null | undefined) => (value == null || value === "" ? "null" : q(value));
const arr = (values: string[]) => `[${values.map(q).join(", ")}]`;
/** A card's chat suggestions as a trailing argument, or nothing when there are none. */
const saidArg = (said: Array<{ who: string; answer: string; quote: string }> | undefined) =>
  said?.length ? `, [${said.map((s) => `Said(${q(s.who)}, ${q(s.answer)}, ${q(s.quote)})`).join(", ")}]` : "";

/** One card as an OpenUI Lang component call. */
export function draftToOpenUI(d: Draft): string {
  switch (d.kind) {
    case "poll":
      return `Poll(${q(d.title)}, ${arr(d.options)}, ${qn(d.closesAt)}${saidArg(d.said)})`;
    case "when":
      return `When(${q(d.title)}, ${arr(d.slots)}, ${qn(d.closesAt)}${saidArg(d.said)})`;
    case "wheel":
      return d.source === "custom"
        ? `Wheel(${q(d.title)}, "custom", ${arr(d.names)})`
        : `Wheel(${q(d.title)}, ${q(d.source)})`;
    case "rsvp":
      return `WhosIn(${q(d.title)}${saidArg(d.said)})`;
    case "countdown":
      return `Countdown(${q(d.title)}, ${q(d.at)}, ${qn(d.label)})`;
    case "bring":
      return `BringList(${q(d.title)}, ${arr(d.items)}${saidArg(d.said)})`;
    case "todos":
      return `Todos(${q(d.title)}, ${arr(d.items)}${saidArg(d.said)})`;
    case "itinerary":
      return `Itinerary(${q(d.title)}, [${d.stops.map((s) => `Stop(${q(s.time)}, ${q(s.label)})`).join(", ")}])`;
    case "split":
      return `SplitCosts(${q(d.title)}, [${d.expenses
        .map((e) => `Expense(${q(e.label)}, ${e.amount}, ${qn(e.paidBy)})`)
        .join(", ")}])`;
    case "chipin":
      return `ChipIn(${q(d.title)}, ${d.goal}${saidArg(d.said)})`;
    case "rides":
      return `Rides(${q(d.title)}${saidArg(d.said)})`;
    case "bill":
      return `Bill(${q(d.title)}, [${d.items.map((i) => `BillLine(${q(i.label)}, ${i.amount})`).join(", ")}], ${d.extra}, ${qn(d.paidBy)}, ${qn(d.place)})`;
    case "place":
      return `Place(${q(d.title)}, ${q(d.address)}, ${qn(d.note)})`;
    case "link":
      return `LinkCard(${q(d.title)}, ${q(d.url)}, ${qn(d.note)})`;
    case "note":
      return `Note(${q(d.title)}, ${q(d.body)})`;
    case "question":
      return `Question(${q(d.title)}${saidArg(d.said)})`;
    case "checkin":
      return `CheckIn(${q(d.title)}, ${d.days})`;
    case "photos":
      return `PhotoWall(${q(d.title)}, ${qn(d.prompt)})`;
  }
}

function answerToOpenUI(a: Answer): string {
  switch (a.do) {
    case "vote":
      return `Vote(${q(a.cardId)}, ${q(a.optionId)})`;
    case "rsvp":
      return `Rsvp(${q(a.cardId)}, ${q(a.value)})`;
    case "claim":
      return `Claim(${q(a.cardId)}, ${q(a.itemId)})`;
    case "add_item":
      return `AddItem(${q(a.cardId)}, ${q(a.label)}, ${a.claim})`;
    case "answer":
      return `Reply(${q(a.cardId)}, ${q(a.text)})`;
    case "ack":
      return `Ack(${q(a.cardId)})`;
    case "pledge":
      return `Pledge(${q(a.cardId)}, ${a.amount})`;
    case "pick_slots":
      return `PickSlots(${q(a.cardId)}, ${arr(a.slotIds)})`;
    case "no_slots":
      return `NoSlots(${q(a.cardId)})`;
    case "spin":
      return `Spin(${q(a.cardId)})`;
    case "tick":
      return `Tick(${q(a.cardId)}, ${q(a.itemId)}, ${a.done})`;
    case "release":
      return `Release(${q(a.cardId)}, ${q(a.itemId)})`;
    case "expense":
      return `AddExpense(${q(a.cardId)}, ${q(a.label)}, ${a.amount})`;
    case "checkin":
      return `MarkCheckIn(${q(a.cardId)})`;
    case "offer_ride":
      return `OfferRide(${q(a.cardId)}, ${a.seats}, ${qn(a.from)})`;
    case "join_ride":
      return `JoinRide(${q(a.cardId)}, ${q(a.rideId)})`;
    case "leave_ride":
      return `LeaveRide(${q(a.cardId)})`;
    case "close":
      return `CloseCard(${q(a.cardId)})`;
    case "pin":
      return `Pin(${q(a.cardId)}, ${a.pinned})`;
    case "remove":
      return `RemoveCard(${q(a.cardId)})`;
    case "recolor":
      return `Recolor(${q(a.cardId)}, ${q(a.color)})`;
    case "rename":
      return `Rename(${q(a.cardId)}, ${q(a.title)})`;
    case "add_option":
      return `AddOption(${q(a.cardId)}, ${q(a.label)})`;
    case "move":
      return `MoveCard(${q(a.cardId)}, ${q(a.to)})`;
    case "focus":
      return `FocusCard(${q(a.cardId)})`;
    case "share":
      return `ShareCard(${q(a.cardId)})`;
    case "view":
      return `ShowView(${q(a.view)})`;
    case "currency":
      return `SetCurrency(${q(a.code)})`;
    case "rename_group":
      return `RenameGroup(${q(a.name)})`;
    case "look":
      return `SetLook(${qn(a.bg)}, ${qn(a.pattern)}, ${qn(a.cards)})`;
    case "upi":
      return `SetUpi(${q(a.upi)})`;
    case "had":
      return `HadItem(${q(a.cardId)}, ${q(a.itemId)})`;
    case "paid_bill":
      return `PaidBill(${q(a.cardId)})`;
  }
}

function replyToOpenUI(r: ReplyBlock): string {
  switch (r.view) {
    case "say":
      return `Say(${q(r.text)})`;
    case "who_is_left":
      return `WhoIsLeft(${qn(r.cardId)})`;
    case "tally":
      return `Tally(${q(r.cardId)})`;
    case "headcount":
      return `Headcount(${q(r.cardId)})`;
    case "settle":
      return `Settle(${qn(r.cardId)})`;
    case "unclaimed":
      return `Unclaimed(${q(r.cardId)})`;
    case "agenda":
      return `Agenda(${qn(r.plan)})`;
    case "needs_me":
      return "NeedsMe()";
    case "catch_up":
      return "CatchUp()";
  }
}

/**
 * Write a plan as an OpenUI Lang program: the layout line first, then one
 * statement per card, the same shape the model is asked to produce.
 */
export function planToOpenUI(plan: PlanDraft, answers: Answer[] = [], reply: ReplyBlock[] = []): string {
  const cardNames = plan.cards.map((_, i) => `card${i + 1}`);
  const answerNames = answers.map((_, i) => `answer${i + 1}`);
  const replyNames = reply.map((_, i) => `view${i + 1}`);
  const rest = reply.length
    ? `, [${answerNames.join(", ")}], [${replyNames.join(", ")}]`
    : answers.length
      ? `, [${answerNames.join(", ")}]`
      : "";
  const lines = [
    `root = Plan(${qn(plan.plan)}, [${cardNames.join(", ")}]${rest})`,
    ...plan.cards.map((card, i) => `${cardNames[i]} = ${draftToOpenUI(card)}`),
    ...answers.map((answer, i) => `${answerNames[i]} = ${answerToOpenUI(answer)}`),
    ...reply.map((block, i) => `${replyNames[i]} = ${replyToOpenUI(block)}`),
  ];
  return lines.join("\n");
}
