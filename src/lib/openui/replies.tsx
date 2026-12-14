"use client";

import { defineComponent, useTriggerAction } from "@openuidev/react-lang";
import { ArrowUpRight, BellRing, History } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { since } from "../catchup";
import { useSeen } from "../seen";
import type { ReactNode } from "react";
import { KIND } from "../kinds";
import { money } from "../money";
import { planSummaries } from "../plan";
import {
  billSummary,
  isAnswerable,
  isDone,
  nameOf,
  needsYou,
  pollTally,
  settleUp,
  splitTotal,
  waitingOn,
  whenTally,
} from "../selectors";
import { useGroup } from "../store";
import type { Card } from "../types";
import * as spec from "./spec";

/**
 * Reply views: how Rollcall answers a question about the board.
 *
 * The model only chooses which views to show and which card each is about.
 * Every name, count and amount below is read from the live group, so a reply
 * cannot show a number the model made up, and it keeps updating as people
 * answer. Buttons fire OpenUI actions, which the composer turns into the same
 * board actions a tap on the card itself would.
 */

/** Action names the composer listens for. */
export const REPLY_ACTION = {
  open: "OpenCard",
  nudge: "CopyNudge",
  vote: "Vote",
  rsvp: "Rsvp",
  claim: "Claim",
} as const;

function useCard<K extends Card["kind"]>(cardId: string | null | undefined, kinds: K[]) {
  const { group } = useGroup();
  const card = cardId ? group.cards.find((c) => c.id === cardId) : undefined;
  return card && (kinds as string[]).includes(card.kind) ? (card as Extract<Card, { kind: K }>) : undefined;
}

function Panel({ label, title, cardId, children }: { label: string; title?: string; cardId?: string; children: ReactNode }) {
  const trigger = useTriggerAction();
  return (
    <section className="animate-land rounded-2xl border-[1.5px] border-ink bg-white p-3 shadow-hard-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted">{label}</p>
          {title && <h4 className="font-display text-base font-bold leading-snug">{title}</h4>}
        </div>
        {cardId && (
          <button
            type="button"
            onClick={() => void trigger("Show this card", undefined, { type: REPLY_ACTION.open, params: { cardId } })}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-cobalt hover:bg-ink/[0.06]"
          >
            Show card <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted">{children}</p>;

function People({ ids }: { ids: string[] }) {
  const { group, me } = useGroup();
  if (ids.length === 0) return <span className="text-muted">nobody yet</span>;
  return <>{ids.map((id) => nameOf(group.members, id, me)).join(", ")}</>;
}

function NudgeButton({ cardId }: { cardId: string | null }) {
  const trigger = useTriggerAction();
  return (
    <button
      type="button"
      onClick={() => void trigger("Copy a nudge", undefined, { type: REPLY_ACTION.nudge, params: { cardId } })}
      className="mt-2 inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-ink bg-highlight px-3 py-1.5 text-xs font-bold shadow-hard-sm active:translate-x-px active:translate-y-px active:shadow-none"
    >
      <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
      Copy a nudge for the chat
    </button>
  );
}

// ---------- Say ----------

const Say = defineComponent({
  name: spec.Say.name,
  description: spec.Say.description,
  props: spec.Say.props,
  component: ({ props }) => <p className="animate-land font-display text-lg font-bold leading-snug">{props.text}</p>,
});

// ---------- WhoIsLeft ----------

function WhoIsLeftView({ cardId }: { cardId?: string | null }) {
  const { group, me, now } = useGroup();
  const open = group.cards.filter((c) => isAnswerable(c) && !isDone(c, now) && (!cardId || c.id === cardId));
  const one = cardId ? open[0] : undefined;

  if (one) {
    const waiting = waitingOn(one, group.members);
    return (
      <Panel label="Still to answer" title={one.title} cardId={one.id}>
        {waiting.length === 0 ? (
          <Quiet>Everyone has answered.</Quiet>
        ) : (
          <>
            <p className="text-sm font-semibold">
              <People ids={waiting.map((m) => m.id)} />
            </p>
            <NudgeButton cardId={one.id} />
          </>
        )}
      </Panel>
    );
  }

  // Across the board: one row per person, with the cards waiting on them.
  const rows = group.members
    .map((member) => ({
      member,
      cards: open.filter((card) => waitingOn(card, group.members).some((m) => m.id === member.id)),
    }))
    .filter((row) => row.cards.length > 0)
    .sort((a, b) => b.cards.length - a.cards.length);

  return (
    <Panel label="Still to answer">
      {rows.length === 0 ? (
        <Quiet>Everyone has answered everything.</Quiet>
      ) : (
        <>
          <ul className="space-y-1.5">
            {rows.map(({ member, cards }) => (
              <li key={member.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
                <b className="w-16 shrink-0">{nameOf(group.members, member.id, me)}</b>
                <span className="flex min-w-0 flex-1 flex-wrap gap-1">
                  {cards.map((card) => (
                    <span key={card.id} className="rounded-full border border-ink/30 bg-cream px-2 py-0.5 text-xs">
                      {card.title}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <NudgeButton cardId={null} />
        </>
      )}
    </Panel>
  );
}

const WhoIsLeft = defineComponent({
  name: spec.WhoIsLeft.name,
  description: spec.WhoIsLeft.description,
  props: spec.WhoIsLeft.props,
  component: ({ props }) => <WhoIsLeftView cardId={props.cardId} />,
});

// ---------- Tally ----------

function TallyView({ cardId }: { cardId: string }) {
  const { group, me, now } = useGroup();
  const trigger = useTriggerAction();
  const card = useCard(cardId, ["poll", "when"]);
  if (!card) return null;
  const tally = card.kind === "poll" ? pollTally(card) : whenTally(card);
  const top = Math.max(1, ...tally.map((t) => t.count));
  const mine = card.kind === "poll" ? card.votes[me] : undefined;
  const canVote = card.kind === "poll" && !isDone(card, now);
  return (
    <Panel label={card.kind === "poll" ? "The vote, live" : "Which time works, live"} title={card.title} cardId={card.id}>
      <ul className="space-y-1.5">
        {tally.map((t) => {
          const row = (
            <>
              <span
                aria-hidden="true"
                style={{ width: `${Math.round((t.count / top) * 100)}%` }}
                className={`absolute inset-y-0 left-0 rounded-lg ${t.id === mine ? "bg-highlight" : "bg-lilac"}`}
              />
              <span className="relative flex items-center justify-between gap-2 px-2.5 py-1.5 text-sm">
                <span className="font-semibold">
                  {t.label}
                  {t.id === mine && <span className="ml-1.5 text-xs font-bold text-ink/60">your vote</span>}
                </span>
                <span className="font-mono text-xs font-bold tabular-nums">{t.count}</span>
              </span>
            </>
          );
          return (
            <li key={t.id}>
              {canVote ? (
                <button
                  type="button"
                  aria-pressed={t.id === mine}
                  onClick={() =>
                    void trigger(`Vote ${t.label}`, undefined, {
                      type: REPLY_ACTION.vote,
                      params: { cardId: card.id, optionId: t.id },
                    })
                  }
                  className="relative block w-full overflow-hidden rounded-lg border-[1.5px] border-ink bg-white text-left"
                >
                  {row}
                </button>
              ) : (
                <div className="relative overflow-hidden rounded-lg border-[1.5px] border-ink/40 bg-white">{row}</div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted">
        {waitingOn(card, group.members).length === 0
          ? "Everyone has answered."
          : `Waiting on ${waitingOn(card, group.members)
              .map((m) => nameOf(group.members, m.id, me))
              .join(", ")}.`}
        {canVote ? " Tap an option to vote." : ""}
      </p>
    </Panel>
  );
}

const Tally = defineComponent({
  name: spec.Tally.name,
  description: spec.Tally.description,
  props: spec.Tally.props,
  component: ({ props }) => <TallyView cardId={props.cardId} />,
});

// ---------- Headcount ----------

function HeadcountView({ cardId }: { cardId: string }) {
  const { group, me } = useGroup();
  const trigger = useTriggerAction();
  const card = useCard(cardId, ["rsvp"]);
  if (!card) return null;
  const by = (value: "in" | "maybe" | "out") =>
    Object.entries(card.responses)
      .filter(([, v]) => v === value)
      .map(([id]) => id);
  const groups = [
    { value: "in" as const, label: "In", ids: by("in") },
    { value: "maybe" as const, label: "Maybe", ids: by("maybe") },
    { value: "out" as const, label: "Can't", ids: by("out") },
  ];
  const mine = card.responses[me];
  return (
    <Panel label="Who's coming, live" title={card.title} cardId={card.id}>
      <dl className="space-y-1 text-sm">
        {groups.map((g) => (
          <div key={g.value} className="flex gap-2">
            <dt className="w-16 shrink-0 font-bold">
              {g.label} <span className="font-mono text-xs tabular-nums">{g.ids.length}</span>
            </dt>
            <dd className="min-w-0 flex-1">
              <People ids={g.ids} />
            </dd>
          </div>
        ))}
        <div className="flex gap-2 text-muted">
          <dt className="w-16 shrink-0 font-bold">No answer</dt>
          <dd className="min-w-0 flex-1">
            <People ids={waitingOn(card, group.members).map((m) => m.id)} />
          </dd>
        </div>
      </dl>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {groups.map((g) => (
          <button
            key={g.value}
            type="button"
            aria-pressed={mine === g.value}
            onClick={() =>
              void trigger(g.label, undefined, { type: REPLY_ACTION.rsvp, params: { cardId: card.id, value: g.value } })
            }
            className={`rounded-full border-[1.5px] border-ink px-3 py-1 text-xs font-bold ${
              mine === g.value ? "bg-highlight" : "bg-white hover:bg-ink/[0.06]"
            }`}
          >
            {g.value === "in" ? "I'm in" : g.value === "maybe" ? "Maybe" : "Can't"}
          </button>
        ))}
      </div>
    </Panel>
  );
}

const Headcount = defineComponent({
  name: spec.Headcount.name,
  description: spec.Headcount.description,
  props: spec.Headcount.props,
  component: ({ props }) => <HeadcountView cardId={props.cardId} />,
});

// ---------- Settle ----------

function SettleView({ cardId }: { cardId?: string | null }) {
  const { group, me } = useGroup();
  const splits = group.cards.filter(
    (c): c is Extract<Card, { kind: "split" }> => c.kind === "split" && (!cardId || c.id === cardId),
  );
  const bills = group.cards.filter((c): c is Extract<Card, { kind: "bill" }> => c.kind === "bill" && (!cardId || c.id === cardId));
  if (splits.length === 0 && bills.length === 0) {
    return (
      <Panel label="Who pays whom">
        <Quiet>There are no shared costs on the board yet.</Quiet>
      </Panel>
    );
  }
  return (
    <>
      {splits.map((card) => {
        const transfers = settleUp(card, group.members);
        return (
          <Panel key={card.id} label="Who pays whom" title={card.title} cardId={card.id}>
            {transfers.length === 0 ? (
              <Quiet>{card.expenses.length === 0 ? "Nothing has been added yet." : "Everyone is square."}</Quiet>
            ) : (
              <ul className="space-y-1 text-sm">
                {transfers.map((t, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-2">
                    <span>
                      <b>{nameOf(group.members, t.from, me)}</b> {t.from === me ? "pay" : "pays"}{" "}
                      <b>{nameOf(group.members, t.to, me)}</b>
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums">{money(t.cents, group.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-muted">
              Total spent {money(splitTotal(card), group.currency)}, split evenly between {group.members.length}.
            </p>
          </Panel>
        );
      })}
      {bills.map((card) => {
        const sum = billSummary(card);
        const owing = sum.shares.filter((s) => s.member !== card.paidBy);
        return (
          <Panel key={card.id} label="Who owes on the bill" title={card.title} cardId={card.id}>
            {!card.paidBy ? (
              <Quiet>Nobody has said they paid the bill yet.</Quiet>
            ) : owing.length === 0 ? (
              <Quiet>Nobody owes anything yet.</Quiet>
            ) : (
              <ul className="space-y-1 text-sm">
                {owing.map((s) => (
                  <li key={s.member} className="flex items-baseline justify-between gap-2">
                    <span>
                      <b>{nameOf(group.members, s.member, me)}</b> {s.member === me ? "pay" : "pays"}{" "}
                      <b>{nameOf(group.members, card.paidBy!, me)}</b>
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums">{money(s.totalCents, group.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-muted">
              Bill {money(sum.totalCents, group.currency)}
              {sum.unclaimedCents > 0 ? `, ${money(sum.unclaimedCents, group.currency)} not claimed yet.` : ", every item claimed."}
            </p>
          </Panel>
        );
      })}
    </>
  );
}

const Settle = defineComponent({
  name: spec.Settle.name,
  description: spec.Settle.description,
  props: spec.Settle.props,
  component: ({ props }) => <SettleView cardId={props.cardId} />,
});

// ---------- Unclaimed ----------

function UnclaimedView({ cardId }: { cardId: string }) {
  const trigger = useTriggerAction();
  const card = useCard(cardId, ["bring", "todos"]);
  if (!card) return null;
  const free =
    card.kind === "bring" ? card.items.filter((i) => !i.by) : card.items.filter((i) => !i.by && !i.done);
  return (
    <Panel label="Nobody has taken" title={card.title} cardId={card.id}>
      {free.length === 0 ? (
        <Quiet>Everything is taken.</Quiet>
      ) : (
        <ul className="space-y-1.5">
          {free.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 text-sm">
              <span>{item.label}</span>
              <button
                type="button"
                onClick={() =>
                  void trigger(`I'll take ${item.label}`, undefined, {
                    type: REPLY_ACTION.claim,
                    params: { cardId: card.id, itemId: item.id },
                  })
                }
                className="shrink-0 rounded-full border-[1.5px] border-ink bg-white px-2.5 py-0.5 text-xs font-bold hover:bg-highlight"
              >
                I&apos;ll take it
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const Unclaimed = defineComponent({
  name: spec.Unclaimed.name,
  description: spec.Unclaimed.description,
  props: spec.Unclaimed.props,
  component: ({ props }) => <UnclaimedView cardId={props.cardId} />,
});

// ---------- Agenda ----------

function AgendaView({ plan }: { plan?: string | null }) {
  const { group, me, now } = useGroup();
  const all = planSummaries(group, now, { id: me, word: "you" });
  const wanted = plan?.trim().toLowerCase();
  const named = wanted ? all.filter((p) => p.name.toLowerCase() === wanted) : [];
  const plans = (named.length > 0 ? named : all.filter((p) => p.name)).slice(0, 3);
  if (plans.length === 0) {
    return (
      <Panel label="The plan">
        <Quiet>No plans on the board yet.</Quiet>
      </Panel>
    );
  }
  return (
    <>
      {plans.map((p) => (
        <Panel key={p.name} label="The plan" title={p.name}>
          <dl className="space-y-1 text-sm">
            {p.facts.map((fact, i) => (
              <div key={`${fact.cardId}-${i}`} className="flex gap-2">
                <dt className="w-20 shrink-0 font-bold">{fact.label}</dt>
                <dd className="min-w-0 flex-1">
                  {fact.value}
                  {fact.detail && <span className="block text-xs text-muted">{fact.detail}</span>}
                </dd>
              </div>
            ))}
          </dl>
          {p.open.length > 0 && (
            <ul className="mt-2 space-y-0.5 border-t border-ink/15 pt-2 text-xs text-muted">
              {p.open.map((o, i) => (
                <li key={`${o.cardId}-${i}`}>Still open: {o.text}</li>
              ))}
            </ul>
          )}
        </Panel>
      ))}
    </>
  );
}

const Agenda = defineComponent({
  name: spec.Agenda.name,
  description: spec.Agenda.description,
  props: spec.Agenda.props,
  component: ({ props }) => <AgendaView plan={props.plan} />,
});

// ---------- NeedsMe ----------

function NeedsMeView() {
  const { group, me, now } = useGroup();
  const trigger = useTriggerAction();
  const cards = group.cards.filter((c) => needsYou(c, me, now));
  return (
    <Panel label="Waiting on you">
      {cards.length === 0 ? (
        <Quiet>Nothing. You&apos;re all caught up.</Quiet>
      ) : (
        <ul className="space-y-1">
          {cards.map((card) => {
            const Icon = KIND[card.kind].icon;
            return (
              <li key={card.id}>
                <button
                  type="button"
                  onClick={() =>
                    void trigger("Show this card", undefined, { type: REPLY_ACTION.open, params: { cardId: card.id } })
                  }
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-ink/[0.06]"
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{card.title}</span>
                  <span className="shrink-0 text-xs text-muted">{KIND[card.kind].stamp}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-cobalt" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

const NeedsMe = defineComponent({
  name: spec.NeedsMe.name,
  description: spec.NeedsMe.description,
  props: spec.NeedsMe.props,
  component: () => <NeedsMeView />,
});

// ---------- CatchUp ----------

function CatchUpView() {
  const { group, me, now } = useGroup();
  const { before, at, changes } = useSeen();
  const trigger = useTriggerAction();
  const member = (id?: string) => (id ? group.members.find((m) => m.id === id) : undefined);
  return (
    <Panel label={at ? `Since you were here · ${since(at, now)}` : "Since you were here"}>
      {!before ? (
        <Quiet>This is your first visit here, so there is nothing to catch up on yet.</Quiet>
      ) : changes.length === 0 ? (
        <Quiet>Nothing new. You&apos;re up to date.</Quiet>
      ) : (
        <ul className="space-y-1">
          {changes.slice(0, 12).map((c, i) => {
            const who = member(c.who);
            return (
              <li key={i}>
                <button
                  type="button"
                  disabled={!c.cardId}
                  onClick={() => c.cardId && void trigger("Show this card", undefined, { type: REPLY_ACTION.open, params: { cardId: c.cardId } })}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm enabled:hover:bg-ink/[0.06]"
                >
                  {who ? <Avatar member={who} /> : <History className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  <span className="min-w-0 flex-1">
                    {who && <b>{nameOf(group.members, who.id, me)} </b>}
                    {c.text}
                  </span>
                  {c.cardId && <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-cobalt" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
          {changes.length > 12 && <li className="px-2 text-xs text-muted">and {changes.length - 12} more</li>}
        </ul>
      )}
    </Panel>
  );
}

const CatchUp = defineComponent({
  name: spec.CatchUp.name,
  description: spec.CatchUp.description,
  props: spec.CatchUp.props,
  component: () => <CatchUpView />,
});

export const REPLY_VIEWS = [Say, WhoIsLeft, Tally, Headcount, Settle, Unclaimed, Agenda, NeedsMe, CatchUp];
