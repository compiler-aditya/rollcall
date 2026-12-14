"use client";

import { createLibrary, defineComponent, useIsStreaming } from "@openuidev/react-lang";
import { Check, Hand, MessageCircle, Plus, ThumbsUp, Vote as VoteIcon } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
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
  component: ({ props }) => (
    <Tile kind="poll" title={props.title}>
      <Chips items={props.options} />
      {props.closesAt && <Sub>Closes {when(props.closesAt)}</Sub>}
    </Tile>
  ),
});

const When = defineComponent({
  name: spec.When.name,
  description: spec.When.description,
  props: spec.When.props,
  component: ({ props }) => (
    <Tile kind="when" title={props.title}>
      <Chips items={props.slots} />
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
  component: ({ props }) => (
    <Tile kind="rsvp" title={props.title}>
      <Chips items={["I'm in", "Maybe", "Can't"]} />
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
  component: ({ props }) => (
    <Tile kind="bring" title={props.title}>
      <Rows items={props.items} />
    </Tile>
  ),
});

const Todos = defineComponent({
  name: spec.Todos.name,
  description: spec.Todos.description,
  props: spec.Todos.props,
  component: ({ props }) => (
    <Tile kind="todos" title={props.title}>
      <Rows items={props.items} />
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
  component: ({ props }) => (
    <Tile kind="chipin" title={props.title}>
      <Sub>Goal: {props.goal}</Sub>
    </Tile>
  ),
});

const Rides = defineComponent({
  name: spec.Rides.name,
  description: spec.Rides.description,
  props: spec.Rides.props,
  component: ({ props }) => (
    <Tile kind="rides" title={props.title}>
      <Chips items={["I can drive", "I need a seat"]} />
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
  component: ({ props }) => (
    <Tile kind="question" title={props.title}>
      <Sub>Everyone answers in a few words</Sub>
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
    ChipIn, Rides, Place, LinkCard, Note, Question, CheckIn, PhotoWall,
    Vote, Rsvp, Claim, AddItem, Reply, Ack, Pledge,
    ...REPLY_VIEWS,
  ],
});
