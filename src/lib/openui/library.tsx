"use client";

import { createLibrary, defineComponent, useIsStreaming } from "@openuidev/react-lang";
import {
  ArrowUpDown,
  Car,
  Check,
  Eye,
  Flame,
  Hand,
  LayoutGrid,
  MessageCircle,
  Palette,
  Pencil,
  Pin as PinIcon,
  Plus,
  MessageSquareQuote,
  Receipt,
  ReceiptText,
  Send,
  Square,
  ThumbsUp,
  Trash2,
  Undo2,
  Vote as VoteIcon,
  Wand2,
} from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import type { z } from "zod";
import { KIND } from "../kinds";
import { CARD_COLORS, KIND_COLOR } from "../look";
import type { CardKind } from "../types";
import { REPLY_VIEWS } from "./replies";
import * as spec from "./spec";

/**
 * The Rollcall component library with its drawings: the same components the
 * model is told about (spec.ts), each paired with how it looks. OpenUI's
 * Renderer uses this to draw a plan while the model is still writing it, one
 * card per finished line.
 */

const HEX = new Map(CARD_COLORS.map((c) => [c.id, c.hex]));

/** Lets an answer chip say which card it is about, by the card's own title. */
export interface OpenCard {
  title: string;
  options?: Array<{ id: string; label: string }>;
}
const BoardContext = createContext<(cardId: string) => OpenCard | undefined>(() => undefined);
export const BoardLookup = BoardContext.Provider;

function Tile({ kind, title, children }: { kind: CardKind; title: string; children?: ReactNode }) {
  const info = KIND[kind];
  const Icon = info.icon;
  return (
    <article
      style={{ backgroundColor: HEX.get(KIND_COLOR[kind]) ?? "#ffffff" }}
      className="animate-land rounded-2xl border-[1.5px] border-ink p-3 shadow-hard-sm"
    >
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-ink/70">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {info.stamp}
      </p>
      <h4 className="mt-1 font-display text-base font-bold leading-snug">{title || "…"}</h4>
      {children}
    </article>
  );
}

function Chips({ items }: { items?: string[] | null }) {
  if (!items?.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1">
      {items.map((item, i) => (
        <li key={`${item}-${i}`} className="rounded-full border border-ink/40 bg-white/70 px-2 py-0.5 text-xs font-semibold">
          {item}
        </li>
      ))}
    </ul>
  );
}

function Rows({ items }: { items?: string[] | null }) {
  if (!items?.length) return null;
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {items.map((item, i) => (
        <li key={`${item}-${i}`} className="flex items-center gap-2">
          <span className="h-3.5 w-3.5 shrink-0 rounded border-[1.5px] border-ink bg-white" aria-hidden="true" />
          {item}
        </li>
      ))}
    </ul>
  );
}

const Sub = ({ children }: { children: ReactNode }) => (
  <p className="mt-1.5 text-xs font-semibold text-ink/70">{children}</p>
);

function when(iso?: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// ---------- cards ----------

const Poll = defineComponent({
  name: spec.Poll.name,
  description: spec.Poll.description,
  props: spec.Poll.props,
  component: ({ props, renderNode }) => (
    <Tile kind="poll" title={props.title}>
      <Chips items={props.options} />
      {props.closesAt && <Sub>Closes {when(props.closesAt)}</Sub>}
      <SaidList said={props.said} renderNode={renderNode} />
    </Tile>
  ),
});

const When = defineComponent({
  name: spec.When.name,
  description: spec.When.description,
  props: spec.When.props,
  component: ({ props, renderNode }) => (
    <Tile kind="when" title={props.title}>
      <Chips items={props.slots} />
      <SaidList said={props.said} renderNode={renderNode} />
    </Tile>
  ),
});

const Wheel = defineComponent({
  name: spec.Wheel.name,
  description: spec.Wheel.description,
  props: spec.Wheel.props,
  component: ({ props }) => (
    <Tile kind="wheel" title={props.title}>
      {props.source === "custom" ? (
        <Chips items={props.names} />
      ) : (
        <Sub>{props.source === "going" ? "Picks from the people who said yes" : "Picks from everyone in the group"}</Sub>
      )}
    </Tile>
  ),
});

const WhosIn = defineComponent({
  name: spec.WhosIn.name,
  description: spec.WhosIn.description,
  props: spec.WhosIn.props,
  component: ({ props, renderNode }) => (
    <Tile kind="rsvp" title={props.title}>
      <Chips items={["I'm in", "Maybe", "Can't"]} />
      <SaidList said={props.said} renderNode={renderNode} />
    </Tile>
  ),
});

const Countdown = defineComponent({
  name: spec.Countdown.name,
  description: spec.Countdown.description,
  props: spec.Countdown.props,
  component: ({ props }) => (
    <Tile kind="countdown" title={props.title}>
      <p className="mt-1.5 font-display text-lg font-bold">{when(props.at) ?? "…"}</p>
      {props.label && <Sub>{props.label}</Sub>}
    </Tile>
  ),
});

const BringList = defineComponent({
  name: spec.BringList.name,
  description: spec.BringList.description,
  props: spec.BringList.props,
  component: ({ props, renderNode }) => (
    <Tile kind="bring" title={props.title}>
      <Rows items={props.items} />
      <SaidList said={props.said} renderNode={renderNode} />
    </Tile>
  ),
});

const Todos = defineComponent({
  name: spec.Todos.name,
  description: spec.Todos.description,
  props: spec.Todos.props,
  component: ({ props, renderNode }) => (
    <Tile kind="todos" title={props.title}>
      <Rows items={props.items} />
      <SaidList said={props.said} renderNode={renderNode} />
    </Tile>
  ),
});

const Stop = defineComponent({
  name: spec.Stop.name,
  description: spec.Stop.description,
  props: spec.Stop.props,
  component: ({ props }) => (
    <li className="flex gap-2 text-sm">
      <span className="w-14 shrink-0 font-mono text-xs font-bold tabular-nums">{props.time}</span>
      <span>{props.label}</span>
    </li>
  ),
});

const Itinerary = defineComponent({
  name: spec.Itinerary.name,
  description: spec.Itinerary.description,
  props: spec.Itinerary.props,
  component: ({ props, renderNode }) => (
    <Tile kind="itinerary" title={props.title}>
      <ol className="mt-2 space-y-1">{renderNode(props.stops)}</ol>
    </Tile>
  ),
});

const Expense = defineComponent({
  name: spec.Expense.name,
  description: spec.Expense.description,
  props: spec.Expense.props,
  component: ({ props }) => (
    <li className="flex items-baseline justify-between gap-2 text-sm">
      <span>
        {props.label}
        {props.paidBy ? <span className="text-ink/60"> · {props.paidBy} paid</span> : null}
      </span>
      <span className="font-mono text-xs font-bold tabular-nums">{props.amount}</span>
    </li>
  ),
});

const SplitCosts = defineComponent({
  name: spec.SplitCosts.name,
  description: spec.SplitCosts.description,
  props: spec.SplitCosts.props,
  component: ({ props, renderNode }) => (
    <Tile kind="split" title={props.title}>
      <ul className="mt-2 space-y-1">{renderNode(props.expenses)}</ul>
    </Tile>
  ),
});

const ChipIn = defineComponent({
  name: spec.ChipIn.name,
  description: spec.ChipIn.description,
  props: spec.ChipIn.props,
  component: ({ props, renderNode }) => (
    <Tile kind="chipin" title={props.title}>
      <Sub>Goal: {props.goal}</Sub>
      <SaidList said={props.said} renderNode={renderNode} />
    </Tile>
  ),
});

const Rides = defineComponent({
  name: spec.Rides.name,
  description: spec.Rides.description,
  props: spec.Rides.props,
  component: ({ props, renderNode }) => (
    <Tile kind="rides" title={props.title}>
      <Chips items={["I can drive", "I need a seat"]} />
      <SaidList said={props.said} renderNode={renderNode} />
    </Tile>
  ),
});

const Place = defineComponent({
  name: spec.Place.name,
  description: spec.Place.description,
  props: spec.Place.props,
  component: ({ props }) => (
    <Tile kind="place" title={props.title}>
      <p className="mt-1.5 text-sm font-semibold">{props.address}</p>
      {props.note && <Sub>{props.note}</Sub>}
    </Tile>
  ),
});

const LinkCard = defineComponent({
  name: spec.LinkCard.name,
  description: spec.LinkCard.description,
  props: spec.LinkCard.props,
  component: ({ props }) => (
    <Tile kind="link" title={props.title}>
      <p className="mt-1.5 truncate font-mono text-xs">{props.url}</p>
      {props.note && <Sub>{props.note}</Sub>}
    </Tile>
  ),
});

const Note = defineComponent({
  name: spec.Note.name,
  description: spec.Note.description,
  props: spec.Note.props,
  component: ({ props }) => (
    <Tile kind="note" title={props.title}>
      <p className="mt-1.5 text-sm leading-snug">{props.body}</p>
    </Tile>
  ),
});

const Question = defineComponent({
  name: spec.Question.name,
  description: spec.Question.description,
  props: spec.Question.props,
  component: ({ props, renderNode }) => (
    <Tile kind="question" title={props.title}>
      <Sub>Everyone answers in a few words</Sub>
      <SaidList said={props.said} renderNode={renderNode} />
    </Tile>
  ),
});

const CheckIn = defineComponent({
  name: spec.CheckIn.name,
  description: spec.CheckIn.description,
  props: spec.CheckIn.props,
  component: ({ props }) => (
    <Tile kind="checkin" title={props.title}>
      <Sub>{props.days} days in a row</Sub>
    </Tile>
  ),
});

const PhotoWall = defineComponent({
  name: spec.PhotoWall.name,
  description: spec.PhotoWall.description,
  props: spec.PhotoWall.props,
  component: ({ props }) => (
    <Tile kind="photos" title={props.title}>
      {props.prompt && <Sub>{props.prompt}</Sub>}
    </Tile>
  ),
});

// ---------- from a pasted chat ----------

/** What people already said in the chat, quoted, under the card it answers. */
function SaidList({ said, renderNode }: { said?: unknown[] | null; renderNode: (node: unknown) => ReactNode }) {
  if (!Array.isArray(said) || said.length === 0) return null;
  return (
    <div className="mt-2 rounded-lg border border-dashed border-ink/35 bg-white/65 px-2 py-1.5">
      <p className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-widest text-ink/60">
        <MessageSquareQuote className="h-3 w-3" aria-hidden="true" />
        From the chat · each person confirms
      </p>
      <ul className="mt-1 space-y-1">{renderNode(said)}</ul>
    </div>
  );
}

const Said = defineComponent({
  name: spec.Said.name,
  description: spec.Said.description,
  props: spec.Said.props,
  component: ({ props }) => (
    <li className="text-xs leading-snug">
      <b>{props.who}</b> <span className="rounded bg-highlight px-1 font-semibold">{props.answer}</span>{" "}
      {props.quote && <span className="italic text-ink/65">“{props.quote}”</span>}
    </li>
  ),
});

// ---------- a bill ----------

const BillLine = defineComponent({
  name: spec.BillLine.name,
  description: spec.BillLine.description,
  props: spec.BillLine.props,
  component: ({ props }) => (
    <li className="flex items-baseline justify-between gap-2 text-sm">
      <span>{props.label}</span>
      <span className="font-mono text-xs font-bold tabular-nums">{Number.isFinite(props.amount) ? props.amount.toFixed(2) : "…"}</span>
    </li>
  ),
});

const Bill = defineComponent({
  name: spec.Bill.name,
  description: spec.Bill.description,
  props: spec.Bill.props,
  component: ({ props, renderNode }) => {
    const lines = Array.isArray(props.items) ? props.items.length : 0;
    return (
      <Tile kind="bill" title={props.title}>
        {props.place && <Sub>{props.place}</Sub>}
        <ul className="mt-2 space-y-1">{renderNode(props.items)}</ul>
        {lines > 0 && (
          <p className="mt-2 flex justify-between border-t border-dashed border-ink/30 pt-1.5 text-xs text-ink/70">
            <span>
              {lines} {lines === 1 ? "item" : "items"} · everyone taps what they had
            </span>
            {typeof props.total === "number" ? <b className="font-mono tabular-nums">Total {props.total.toFixed(2)}</b> : null}
          </p>
        )}
      </Tile>
    );
  },
});

// ---------- answers ----------

function AnswerChip({ icon, cardId, children }: { icon: ReactNode; cardId: string; children: ReactNode }) {
  const card = useContext(BoardContext)(cardId);
  return (
    <span className="animate-land inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-highlight px-2.5 py-1 text-xs font-bold shadow-hard-sm">
      {icon}
      <span>{children}</span>
      {card && <span className="font-semibold text-ink/70">on “{card.title}”</span>}
    </span>
  );
}

function VoteChip({ cardId, optionId }: { cardId: string; optionId: string }) {
  const card = useContext(BoardContext)(cardId);
  const label = card?.options?.find((o) => o.id === optionId)?.label;
  return (
    <AnswerChip icon={<VoteIcon className="h-3.5 w-3.5" aria-hidden="true" />} cardId={cardId}>
      Vote{label ? `: ${label}` : ""}
    </AnswerChip>
  );
}

function ClaimChip({ cardId, itemId }: { cardId: string; itemId: string }) {
  const card = useContext(BoardContext)(cardId);
  const label = card?.options?.find((o) => o.id === itemId)?.label;
  return (
    <AnswerChip icon={<Hand className="h-3.5 w-3.5" aria-hidden="true" />} cardId={cardId}>
      I&apos;ll take{label ? ` ${label}` : " it"}
    </AnswerChip>
  );
}

const Vote = defineComponent({
  name: spec.Vote.name,
  description: spec.Vote.description,
  props: spec.Vote.props,
  component: ({ props }) => <VoteChip cardId={props.cardId} optionId={props.optionId} />,
});

const Rsvp = defineComponent({
  name: spec.Rsvp.name,
  description: spec.Rsvp.description,
  props: spec.Rsvp.props,
  component: ({ props }) => (
    <AnswerChip icon={<ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />} cardId={props.cardId}>
      {props.value === "in" ? "I'm in" : props.value === "maybe" ? "Maybe" : "Can't make it"}
    </AnswerChip>
  ),
});

const Claim = defineComponent({
  name: spec.Claim.name,
  description: spec.Claim.description,
  props: spec.Claim.props,
  component: ({ props }) => <ClaimChip cardId={props.cardId} itemId={props.itemId} />,
});

const AddItem = defineComponent({
  name: spec.AddItem.name,
  description: spec.AddItem.description,
  props: spec.AddItem.props,
  component: ({ props }) => (
    <AnswerChip icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />} cardId={props.cardId}>
      {props.claim ? "I'll bring" : "Add"} {props.label}
    </AnswerChip>
  ),
});

const Reply = defineComponent({
  name: spec.Reply.name,
  description: spec.Reply.description,
  props: spec.Reply.props,
  component: ({ props }) => (
    <AnswerChip icon={<MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />} cardId={props.cardId}>
      “{props.text}”
    </AnswerChip>
  ),
});

const Ack = defineComponent({
  name: spec.Ack.name,
  description: spec.Ack.description,
  props: spec.Ack.props,
  component: ({ props }) => (
    <AnswerChip icon={<Check className="h-3.5 w-3.5" aria-hidden="true" />} cardId={props.cardId}>
      Seen
    </AnswerChip>
  ),
});

const Pledge = defineComponent({
  name: spec.Pledge.name,
  description: spec.Pledge.description,
  props: spec.Pledge.props,
  component: ({ props }) => (
    <AnswerChip icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />} cardId={props.cardId}>
      Chip in {props.amount}
    </AnswerChip>
  ),
});

// ---------- commands ----------

const I = "h-3.5 w-3.5";

/** The label of one of a card's options (slot, item, ride), by id. */
function useOptionLabel(cardId: string, optionId: string): string | undefined {
  return useContext(BoardContext)(cardId)?.options?.find((o) => o.id === optionId)?.label;
}

function SlotsChip({ cardId, slotIds }: { cardId: string; slotIds: string[] }) {
  const card = useContext(BoardContext)(cardId);
  const labels = slotIds.map((id) => card?.options?.find((o) => o.id === id)?.label).filter(Boolean);
  return (
    <AnswerChip icon={<Check className={I} aria-hidden="true" />} cardId={cardId}>
      {labels.length ? `${labels.join(", ")} works` : "Pick times"}
    </AnswerChip>
  );
}

function ItemChip({ cardId, itemId, verb, icon }: { cardId: string; itemId: string; verb: string; icon: ReactNode }) {
  const label = useOptionLabel(cardId, itemId);
  return (
    <AnswerChip icon={icon} cardId={cardId}>
      {verb}
      {label ? ` ${label}` : ""}
    </AnswerChip>
  );
}

function RideChip({ cardId, rideId }: { cardId: string; rideId: string }) {
  const label = useOptionLabel(cardId, rideId);
  return (
    <AnswerChip icon={<Car className={I} aria-hidden="true" />} cardId={cardId}>
      Take a seat{label ? ` in ${label.split(",")[0]}` : ""}
    </AnswerChip>
  );
}

/** An OpenUI component for a command, drawn as a chip. Name, description and props come from spec.ts. */
function command<T extends z.ZodObject>(
  def: { name: string; description: string; props: T },
  draw: (props: z.infer<T>) => ReactNode,
) {
  return defineComponent({
    name: def.name,
    description: def.description,
    props: def.props,
    component: ({ props }) => <>{draw(props as z.infer<T>)}</>,
  });
}

const PickSlots = command(spec.PickSlots, (p) => <SlotsChip cardId={p.cardId} slotIds={p.slotIds ?? []} />);
const NoSlots = command(spec.NoSlots, (p) => (
  <AnswerChip icon={<Square className={I} aria-hidden="true" />} cardId={p.cardId}>
    None of these work
  </AnswerChip>
));
const Spin = command(spec.Spin, (p) => (
  <AnswerChip icon={<Wand2 className={I} aria-hidden="true" />} cardId={p.cardId}>
    Spin the wheel
  </AnswerChip>
));
const Tick = command(spec.Tick, (p) => (
  <ItemChip
    cardId={p.cardId}
    itemId={p.itemId}
    verb={p.done === false ? "Reopen" : "Done:"}
    icon={<Check className={I} aria-hidden="true" />}
  />
));
const Release = command(spec.Release, (p) => (
  <ItemChip cardId={p.cardId} itemId={p.itemId} verb="Give back" icon={<Undo2 className={I} aria-hidden="true" />} />
));
const AddExpense = command(spec.AddExpense, (p) => (
  <AnswerChip icon={<Receipt className={I} aria-hidden="true" />} cardId={p.cardId}>
    I paid {p.amount} for {p.label}
  </AnswerChip>
));
const MarkCheckIn = command(spec.MarkCheckIn, (p) => (
  <AnswerChip icon={<Flame className={I} aria-hidden="true" />} cardId={p.cardId}>
    Check in today
  </AnswerChip>
));
const OfferRide = command(spec.OfferRide, (p) => (
  <AnswerChip icon={<Car className={I} aria-hidden="true" />} cardId={p.cardId}>
    I can drive · {p.seats ?? 3} seats{p.from ? ` from ${p.from}` : ""}
  </AnswerChip>
));
const JoinRide = command(spec.JoinRide, (p) => <RideChip cardId={p.cardId} rideId={p.rideId} />);
const LeaveRide = command(spec.LeaveRide, (p) => (
  <AnswerChip icon={<Car className={I} aria-hidden="true" />} cardId={p.cardId}>
    Leave the ride
  </AnswerChip>
));
const CloseCard = command(spec.CloseCard, (p) => (
  <AnswerChip icon={<Check className={I} aria-hidden="true" />} cardId={p.cardId}>
    Close voting
  </AnswerChip>
));
const Pin = command(spec.Pin, (p) => (
  <AnswerChip icon={<PinIcon className={I} aria-hidden="true" />} cardId={p.cardId}>
    {p.pinned === false ? "Unpin" : "Pin"}
  </AnswerChip>
));
const RemoveCard = command(spec.RemoveCard, (p) => (
  <AnswerChip icon={<Trash2 className={I} aria-hidden="true" />} cardId={p.cardId}>
    Remove
  </AnswerChip>
));
const Recolor = command(spec.Recolor, (p) => (
  <AnswerChip icon={<Palette className={I} aria-hidden="true" />} cardId={p.cardId}>
    Colour: {p.color}
  </AnswerChip>
));
const Rename = command(spec.Rename, (p) => (
  <AnswerChip icon={<Pencil className={I} aria-hidden="true" />} cardId={p.cardId}>
    Rename to “{p.title}”
  </AnswerChip>
));
const AddOption = command(spec.AddOption, (p) => (
  <AnswerChip icon={<Plus className={I} aria-hidden="true" />} cardId={p.cardId}>
    Add option {p.label}
  </AnswerChip>
));
const MoveCard = command(spec.MoveCard, (p) => (
  <AnswerChip icon={<ArrowUpDown className={I} aria-hidden="true" />} cardId={p.cardId}>
    Move to the {p.to}
  </AnswerChip>
));
const FocusCard = command(spec.FocusCard, (p) => (
  <AnswerChip icon={<Eye className={I} aria-hidden="true" />} cardId={p.cardId}>
    Open
  </AnswerChip>
));
const ShareCard = command(spec.ShareCard, (p) => (
  <AnswerChip icon={<Send className={I} aria-hidden="true" />} cardId={p.cardId}>
    Send to the chat
  </AnswerChip>
));
const ShowView = command(spec.ShowView, (p) => (
  <AnswerChip icon={<LayoutGrid className={I} aria-hidden="true" />} cardId="">
    Show the {p.view}
  </AnswerChip>
));
const SetCurrency = command(spec.SetCurrency, (p) => (
  <AnswerChip icon={<Receipt className={I} aria-hidden="true" />} cardId="">
    Currency: {p.code}
  </AnswerChip>
));
const RenameGroup = command(spec.RenameGroup, (p) => (
  <AnswerChip icon={<Pencil className={I} aria-hidden="true" />} cardId="">
    Group name: {p.name}
  </AnswerChip>
));
const SetLook = command(spec.SetLook, (p) => (
  <AnswerChip icon={<Palette className={I} aria-hidden="true" />} cardId="">
    New board look{p.bg ? `: ${p.bg}` : ""}
  </AnswerChip>
));
const SetUpi = command(spec.SetUpi, (p) => (
  <AnswerChip icon={<Hand className={I} aria-hidden="true" />} cardId="">
    Save UPI ID {p.upi}
  </AnswerChip>
));

const HadItem = command(spec.HadItem, (p) => (
  <ItemChip cardId={p.cardId} itemId={p.itemId} verb="I had" icon={<ReceiptText className={I} aria-hidden="true" />} />
));
const PaidBill = command(spec.PaidBill, (p) => (
  <AnswerChip icon={<Receipt className={I} aria-hidden="true" />} cardId={p.cardId}>
    I paid the bill
  </AnswerChip>
));

const COMMANDS = [
  PickSlots, NoSlots, Spin, Tick, Release, AddExpense, MarkCheckIn, OfferRide, JoinRide, LeaveRide,
  CloseCard, Pin, RemoveCard, Recolor, Rename, AddOption, MoveCard, FocusCard, ShareCard, ShowView,
  SetCurrency, RenameGroup, SetLook, SetUpi, HadItem, PaidBill,
];

// ---------- the root ----------

function Writing() {
  return (
    <div
      className="shimmer relative min-h-20 overflow-hidden rounded-2xl border-[1.5px] border-dashed border-ink/40 bg-white/60 p-3"
      role="status"
    >
      <p className="text-[10px] font-bold uppercase tracking-widest text-ink/50">Writing the next card</p>
    </div>
  );
}

const Plan = defineComponent({
  name: spec.Plan.name,
  description: spec.Plan.description,
  props: spec.Plan.props,
  component: function PlanRoot({ props, renderNode }) {
    const streaming = useIsStreaming();
    const cards = Array.isArray(props.cards) ? props.cards : [];
    const answers = Array.isArray(props.answers) ? props.answers : [];
    const reply = Array.isArray(props.reply) ? props.reply : [];
    return (
      <div className="space-y-2">
        {reply.length > 0 && <div className="space-y-2">{renderNode(reply)}</div>}
        {props.name && (
          <p className="text-[11px] font-bold uppercase tracking-widest text-muted">{props.name}</p>
        )}
        {answers.length > 0 && <div className="flex flex-wrap gap-1.5">{renderNode(answers)}</div>}
        {(cards.length > 0 || (streaming && reply.length === 0)) && (
          <div className="grid gap-2 sm:grid-cols-2">
            {renderNode(cards)}
            {streaming && <Writing />}
          </div>
        )}
      </div>
    );
  },
});

export const rollcallLibrary = createLibrary({
  root: "Plan",
  id: "rollcall@1.0.0",
  components: [
    Plan, Poll, When, Wheel, WhosIn, Countdown, BringList, Todos, Itinerary, Stop, SplitCosts, Expense,
    ChipIn, Rides, Place, LinkCard, Note, Question, CheckIn, PhotoWall, Bill, BillLine, Said,
    Vote, Rsvp, Claim, AddItem, Reply, Ack, Pledge,
    ...COMMANDS,
    ...REPLY_VIEWS,
  ],
});
