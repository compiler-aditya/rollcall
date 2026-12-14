"use client";

import { Check, HandCoins } from "lucide-react";
import { useState } from "react";
import { AvatarStack } from "@/components/ui/Avatar";
import { money } from "@/lib/money";
import { billSummary, memberById, nameOf } from "@/lib/selectors";
import { useGroup } from "@/lib/store";
import type { BillCard } from "@/lib/types";
import { PaySheet } from "./PaySheet";

/**
 * A bill, line by line. Tap what you had; tap it again to take it back.
 * Shared items are split between everyone on them, and tax and tip follow
 * what each person had. Whoever paid the restaurant gets paid back.
 */
export function BillBody({ card }: { card: BillCard }) {
  const { group, me, dispatch } = useGroup();
  const [paying, setPaying] = useState<number | null>(null);
  const sum = billSummary(card);
  const mine = sum.shares.find((s) => s.member === me);
  const payer = card.paidBy ? memberById(group.members, card.paidBy) : undefined;
  const owing = sum.shares.filter((s) => s.member !== card.paidBy);
  const unclaimed = card.items.filter((i) => i.by.length === 0);
  const cur = group.currency;

  return (
    <>
      <div className="flex items-end justify-between rounded-xl border-[1.5px] border-ink bg-sand px-3 py-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted">{card.place ?? "Total"}</p>
          <p className="font-display text-3xl font-extrabold leading-none tabular-nums">{money(sum.totalCents, cur)}</p>
        </div>
        <p className="text-right text-xs text-muted">
          {card.extraCents > 0 ? (
            <>
              incl. {money(card.extraCents, cur)}
              <br />
              tax &amp; tip
            </>
          ) : (
            <>
              {card.items.length} {card.items.length === 1 ? "item" : "items"}
            </>
          )}
        </p>
      </div>

      <p className="mt-2.5 text-xs text-muted">Tap what you had. Shared it? Everyone who shared taps it.</p>
      <ul className="mt-1.5 space-y-1.5">
        {card.items.map((item) => {
          const had = item.by.includes(me);
          const people = item.by.map((id) => memberById(group.members, id)).filter((m) => m !== undefined);
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={had}
                onClick={() => dispatch({ type: "bill.toggle", cardId: card.id, itemId: item.id })}
                className={`flex w-full items-center gap-2 rounded-xl border-[1.5px] px-3 py-2 text-left text-sm transition-colors ${
                  had ? "border-cobalt bg-white ring-2 ring-cobalt/25" : item.by.length ? "border-ink bg-white/70 hover:bg-white" : "border-dashed border-ink/50 hover:bg-white/70"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{item.label}</span>
                  {item.by.length > 1 && <span className="ml-1.5 text-xs text-muted">split {item.by.length} ways</span>}
                </span>
                {people.length > 0 && <AvatarStack members={people} max={4} />}
                {had && <Check className="animate-pop h-4 w-4 shrink-0 text-cobalt" strokeWidth={3} aria-hidden="true" />}
                <span className="w-16 shrink-0 text-right font-bold tabular-nums">{money(item.cents, cur)}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {mine && (
        <div className="mt-2.5 flex items-baseline justify-between rounded-xl bg-highlight/70 px-3 py-2 text-sm">
          <span>
            <b>Your share</b>
            {card.extraCents > 0 && (
              <span className="text-xs text-ink/70">
                {" "}
                {money(mine.itemsCents, cur)} + {money(mine.extraCents, cur)} tax &amp; tip
              </span>
            )}
          </span>
          <span className="font-display text-lg font-extrabold tabular-nums">{money(mine.totalCents, cur)}</span>
        </div>
      )}

      {unclaimed.length > 0 && (
        <p className="mt-2 text-xs text-muted">
          Still unclaimed: <b className="text-ink">{money(sum.unclaimedCents, cur)}</b> ({unclaimed.map((i) => i.label).join(", ")})
        </p>
      )}

      <div className="mt-2.5 rounded-xl border-[1.5px] border-dashed border-ink/40 px-3 py-2">
        {payer ? (
          <>
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted">
              {card.paidBy === me ? "You paid · everyone pays you back" : `${payer.short} paid · pay them back`}
            </p>
            {owing.length > 0 ? (
              <ul className="mt-1 space-y-0.5 text-sm">
                {owing.map((s) => (
                  <li key={s.member}>
                    <b>{nameOf(group.members, s.member, me)}</b> <span className="text-muted">{s.member === me ? "owe" : "owes"}</span>{" "}
                    <span className="hl font-bold tabular-nums">{money(s.totalCents, cur)}</span>
                    {s.member === me && cur === "INR" && payer.upi && (
                      <button type="button" className="btn btn-sm btn-primary ml-2" onClick={() => setPaying(s.totalCents)}>
                        Pay
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted">Nobody else has claimed anything yet.</p>
            )}
            {card.paidBy === me && (
              <button type="button" className="mt-1 text-xs font-semibold text-muted underline" onClick={() => dispatch({ type: "bill.paid", cardId: card.id })}>
                I didn&apos;t pay this
              </button>
            )}
          </>
        ) : (
          <button type="button" className="btn btn-ghost w-full" onClick={() => dispatch({ type: "bill.paid", cardId: card.id })}>
            <HandCoins className="h-4 w-4" aria-hidden="true" />I paid the bill
          </button>
        )}
      </div>
      {paying !== null && payer && <PaySheet to={payer} cents={paying} note={card.title} onClose={() => setPaying(null)} />}
    </>
  );
}
