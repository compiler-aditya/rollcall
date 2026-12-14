/**
 * The data model. A group has members, an ordered list of cards and a log of
 * what the automations did. Every change to a group is an Action (see
 * reducer.ts), so the same logic can run in the browser today and on a server
 * later.
 */

import type { BoardLook } from "./look";

export type MemberId = string;

export interface Member {
  id: MemberId;
  name: string;
  /** First name, used in sentences ("Sam paid for kayaks"). */
  short: string;
  /** Avatar colour. */
  color: string;
  /** Their UPI ID, if they added one so the group can pay them. Everyone in the group sees it. */
  upi?: string;
}

export type CardKind =
  | "poll"
  | "when"
  | "wheel"
  | "rsvp"
  | "countdown"
  | "bring"
  | "todos"
  | "itinerary"
  | "split"
  | "note"
  | "question"
  | "checkin"
  | "photos"
  | "place"
  | "link"
  | "rides"
  | "chipin"
  | "bill";

/**
 * Something a member said in the chat a card was made from ("19th works for
 * me"), as the planner read it. It is only a suggestion: it never counts until
 * that member confirms it with a tap, and it goes away when they answer.
 */
export interface Suggestion {
  who: MemberId;
  /** What it would answer, in words: an option, a slot, "in", an item, "drive". */
  answer: string;
  /** Their own words from the chat. */
  quote: string;
}

interface CardBase {
  id: string;
  title: string;
  /** Cards drafted from one sentence share a plan name, e.g. "Saturday dinner". */
  plan?: string;
  createdBy: MemberId;
  createdAt: number;
  pinned?: boolean;
  /** A paper colour someone chose for this card (see look.ts). Unset means the board's default. */
  color?: string;
  /** Up to three stickers stuck on the card. */
  stickers?: string[];
  /** When answers stop being accepted (polls, when-works). */
  closesAt?: number;
  closedAt?: number;
  /** Last time the automation nudged people about this card. */
  nudgedAt?: number;
  /** Last time the automation sent the day-before reminder for this card. */
  remindedAt?: number;
  /** Answers people gave in the chat this card was made from, waiting for each of them to confirm. */
  fromChat?: Suggestion[];
}

export interface Option {
  id: string;
  label: string;
}

export interface PollCard extends CardBase {
  kind: "poll";
  options: Option[];
  /** member -> option id */
  votes: Record<MemberId, string>;
  winnerId?: string;
}

export interface WhenCard extends CardBase {
  kind: "when";
  slots: Option[];
  /** member -> slot ids that work. An empty list means "none of these". */
  picks: Record<MemberId, string[]>;
}

export interface WheelCard extends CardBase {
  kind: "wheel";
  names: string[];
  result?: string;
  spunBy?: MemberId;
}

export type RsvpValue = "in" | "maybe" | "out";

export interface RsvpCard extends CardBase {
  kind: "rsvp";
  responses: Record<MemberId, RsvpValue>;
}

export interface CountdownCard extends CardBase {
  kind: "countdown";
  at: number;
  label?: string;
}

export interface BringItem {
  id: string;
  label: string;
  by?: MemberId;
}

export interface BringCard extends CardBase {
  kind: "bring";
  items: BringItem[];
}

export interface TodoItem {
  id: string;
  label: string;
  by?: MemberId;
  done: boolean;
}

export interface TodosCard extends CardBase {
  kind: "todos";
  items: TodoItem[];
}

export interface Stop {
  id: string;
  time: string;
  label: string;
}

export interface ItineraryCard extends CardBase {
  kind: "itinerary";
  stops: Stop[];
}

export interface Expense {
  id: string;
  by: MemberId;
  label: string;
  cents: number;
}

export interface SplitCard extends CardBase {
  kind: "split";
  expenses: Expense[];
}

export interface NoteCard extends CardBase {
  kind: "note";
  body: string;
  seenBy: MemberId[];
}

export interface QuestionCard extends CardBase {
  kind: "question";
  answers: Record<MemberId, string>;
}

export interface CheckinCard extends CardBase {
  kind: "checkin";
  /** First day of the challenge, as a local YYYY-MM-DD key. */
  startDay: string;
  days: number;
  /** member -> day keys they checked in on */
  checks: Record<MemberId, string[]>;
}

export interface Photo {
  id: string;
  src: string;
  caption?: string;
  by: MemberId;
}

export interface PhotosCard extends CardBase {
  kind: "photos";
  prompt?: string;
  photos: Photo[];
}

/** Where something is happening. Opens in a maps app. */
export interface PlaceCard extends CardBase {
  kind: "place";
  address: string;
  note?: string;
}

/** A link everyone needs: a booking, a playlist, a document. */
export interface LinkCard extends CardBase {
  kind: "link";
  url: string;
  note?: string;
}

export interface Ride {
  id: string;
  driver: MemberId;
  /** Seats the driver has for other people. */
  seats: number;
  /** Where the driver is leaving from. */
  from?: string;
  riders: MemberId[];
}

/** Who is driving, and who is riding with them. */
export interface RidesCard extends CardBase {
  kind: "rides";
  rides: Ride[];
}

/** Collect money toward a goal. Each person says how much they are putting in. */
export interface ChipinCard extends CardBase {
  kind: "chipin";
  goalCents: number;
  /** member -> cents */
  pledges: Record<MemberId, number>;
}

export interface BillItem {
  id: string;
  label: string;
  cents: number;
  /** Who had it. Shared evenly between them. */
  by: MemberId[];
}

/** A restaurant bill, line by line. Everyone taps what they had; tax and tip are shared in proportion. */
export interface BillCard extends CardBase {
  kind: "bill";
  items: BillItem[];
  /** Tax, service and tip together. */
  extraCents: number;
  /** Who paid the restaurant. Everyone else pays them back. */
  paidBy?: MemberId;
  /** Where, if the receipt said. */
  place?: string;
}

export type Card =
  | PollCard
  | WhenCard
  | WheelCard
  | RsvpCard
  | CountdownCard
  | BringCard
  | TodosCard
  | ItineraryCard
  | SplitCard
  | NoteCard
  | QuestionCard
  | CheckinCard
  | PhotosCard
  | PlaceCard
  | LinkCard
  | RidesCard
  | ChipinCard
  | BillCard;

export type LogKind = "nudge" | "result" | "reminder" | "recap";

export interface LogEntry {
  id: string;
  at: number;
  kind: LogKind;
  text: string;
  /** How many emails this stood for. */
  emails: number;
  cardId?: string;
  /** Extra lines, used by the recap. */
  lines?: string[];
}

export interface Group {
  id: string;
  name: string;
  emoji: string;
  members: Member[];
  /** Which member is the person using this browser. */
  youId: MemberId;
  /** Display order, shared by the group. New cards go first, and anyone can rearrange them. */
  cards: Card[];
  log: LogEntry[];
  /** The currency for every amount on the board, e.g. "INR". US dollars when unset. */
  currency?: string;
  /** The board's background and how cards are coloured. Shared by the group. */
  look?: BoardLook;
  demo?: boolean;
}
