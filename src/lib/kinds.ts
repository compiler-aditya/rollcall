import {
  CalendarCheck,
  Car,
  ChartColumn,
  FerrisWheel,
  Flame,
  HandCoins,
  Images,
  Link2,
  ListChecks,
  MapPin,
  MessageCircleQuestion,
  Receipt,
  ReceiptText,
  Route,
  ShoppingBasket,
  StickyNote,
  Ticket,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { CardKind } from "./types";

export interface KindInfo {
  kind: CardKind;
  /** Short label on the card's stamp. */
  stamp: string;
  /** Full name in menus. */
  name: string;
  hint: string;
  icon: LucideIcon;
  group: "Decide" | "Plan" | "Keep in touch";
}

/** Every kind of card, in menu order. */
export const KINDS: KindInfo[] = [
  { kind: "poll", stamp: "Poll", name: "Poll", hint: "Vote on options", icon: ChartColumn, group: "Decide" },
  { kind: "when", stamp: "When works", name: "When works", hint: "Find a time", icon: CalendarCheck, group: "Decide" },
  { kind: "wheel", stamp: "Wheel", name: "Wheel", hint: "Let fate pick", icon: FerrisWheel, group: "Decide" },
  { kind: "rsvp", stamp: "Who's in", name: "Who's in", hint: "Headcount", icon: Users, group: "Plan" },
  { kind: "countdown", stamp: "Countdown", name: "Countdown", hint: "The big day", icon: Ticket, group: "Plan" },
  { kind: "bring", stamp: "Bring", name: "Bring list", hint: "Who brings what", icon: ShoppingBasket, group: "Plan" },
  { kind: "todos", stamp: "To-dos", name: "To-dos", hint: "Split the work", icon: ListChecks, group: "Plan" },
  { kind: "itinerary", stamp: "Itinerary", name: "Itinerary", hint: "The schedule", icon: Route, group: "Plan" },
  { kind: "split", stamp: "Split", name: "Split costs", hint: "Who owes whom", icon: Receipt, group: "Plan" },
  { kind: "chipin", stamp: "Chip in", name: "Chip in", hint: "Collect for a goal", icon: HandCoins, group: "Plan" },
  { kind: "bill", stamp: "Bill", name: "Split a bill", hint: "Tap what you had", icon: ReceiptText, group: "Plan" },
  { kind: "rides", stamp: "Rides", name: "Rides", hint: "Who drives whom", icon: Car, group: "Plan" },
  { kind: "place", stamp: "Place", name: "Place", hint: "Where to meet", icon: MapPin, group: "Plan" },
  { kind: "note", stamp: "Note", name: "Note", hint: "Everyone should see", icon: StickyNote, group: "Keep in touch" },
  { kind: "link", stamp: "Link", name: "Link", hint: "A booking, a playlist", icon: Link2, group: "Keep in touch" },
  { kind: "question", stamp: "Question", name: "Question", hint: "Everyone answers", icon: MessageCircleQuestion, group: "Keep in touch" },
  { kind: "checkin", stamp: "Check-in", name: "Check-in", hint: "A daily streak", icon: Flame, group: "Keep in touch" },
  { kind: "photos", stamp: "Photo wall", name: "Photo wall", hint: "Everyone's photos", icon: Images, group: "Keep in touch" },
];

export const KIND: Record<CardKind, KindInfo> = Object.fromEntries(
  KINDS.map((k) => [k.kind, k]),
) as Record<CardKind, KindInfo>;
