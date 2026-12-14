"use client";

import { Check, MessageSquareQuote, X } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { money } from "@/lib/money";
import { answersToActions, suggestionToAnswer } from "@/lib/planner/answers";
import { rideWords } from "@/lib/planner/materialize";
import { memberById, nameOf } from "@/lib/selectors";
import { newId, useGroup } from "@/lib/store";
import type { Card, Group, Suggestion } from "@/lib/types";

/** A suggestion's answer, the way the card would say it. */
function answerWords(card: Card, s: Suggestion, group: Group): string {
  if (card.kind === "rsvp") return s.answer === "in" ? "I'm in" : s.answer === "maybe" ? "Maybe" : "Can't make it";
  if (card.kind === "chipin") return `Chip in ${money(Math.round(Number(s.answer) * 100), group.currency)}`;
  if (card.kind === "rides") {
    const ride = rideWords(s.answer);
    if (ride && "drive" in ride) return `Can drive · ${ride.drive} ${ride.drive === 1 ? "seat" : "seats"}`;
    if (ride) return `Riding with ${ride.with.replace(/^./, (c) => c.toUpperCase())}`;
  }
  if (card.kind === "bring") return `Bringing ${s.answer}`;
  if (card.kind === "todos") return `Doing "${s.answer}"`;
  return s.answer;
}

/** Why a suggestion can't be confirmed yet, when it can't. */
function notYet(card: Card, s: Suggestion): string {
  if (card.kind === "rides") {
    const ride = rideWords(s.answer);
    if (ride && "with" in ride) return `Waiting for ${ride.with.replace(/^./, (c) => c.toUpperCase())}'s car`;
  }
  return "Answer on the card instead";
}

/**
 * What people said in the chat this card was made from. Nothing here counts
 * until the person who said it confirms: the AI drafts, it never answers for anyone.
 */
export function FromChat({ card }: { card: Card }) {
  const { group, me, now, dispatch, toast } = useGroup();
  const list = card.fromChat ?? [];
  if (list.length === 0) return null;
  const mineFirst = [...list].sort((a, b) => Number(b.who === me) - Number(a.who === me));

  const confirm = (s: Suggestion) => {
    const answer = suggestionToAnswer(card, s, group);
    if (!answer) return;
    const done = answersToActions(group, me, [answer], newId, now);
    done.actions.forEach(dispatch);
    // An answer clears the suggestion by itself; one that changed nothing still has to go.
    if (done.actions.length === 0) dispatch({ type: "card.unsuggest", cardId: card.id });
    toast(done.said.length ? `${done.said.join(". ")}.` : "Confirmed.");
  };

  return (
    <div className="mt-3 rounded-xl border-[1.5px] border-dashed border-ink/40 bg-white/55 px-3 py-2">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-muted">
        <MessageSquareQuote className="h-3.5 w-3.5" aria-hidden="true" />
        From the chat · counts once they confirm
      </p>
      <ul className="mt-1.5 space-y-2">
        {mineFirst.map((s, i) => {
          const member = memberById(group.members, s.who);
          const yours = s.who === me;
          const ready = yours && suggestionToAnswer(card, s, group) !== null;
          return (
            <li key={`${s.who}-${s.answer}-${i}`} className="text-sm">
              <div className="flex items-start gap-2">
                {member && <Avatar member={member} />}
                <div className="min-w-0 flex-1">
                  <p className="leading-snug">
                    <b>{nameOf(group.members, s.who, me)}</b> <span className="rounded bg-highlight px-1 font-semibold">{answerWords(card, s, group)}</span>
                  </p>
                  <p className="mt-0.5 text-xs italic text-ink/65">“{s.quote}”</p>
                </div>
              </div>
              {yours ? (
                <div className="ml-7 mt-1.5 flex flex-wrap items-center gap-1.5">
                  {ready ? (
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => confirm(s)}>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      That&apos;s right
                    </button>
                  ) : (
                    <span className="text-xs text-muted">{notYet(card, s)}</span>
                  )}
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => dispatch({ type: "card.unsuggest", cardId: card.id })}>
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Not what I meant
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
