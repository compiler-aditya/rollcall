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
  waitingOn,
  whenTally,
} from "../selectors";
import { changesSince } from "../catchup";
import type { Card, Group, MemberId } from "../types";
import type { ReplyBlock } from "./schema";

/**
 * What voice mode says out loud for a reply to a question about the board.
 * It reads the same live data the reply views show, so what is said matches
 * what is on screen, and the model never supplies a name or a number.
 */

/** "Sam, Priya and Mei". */
export function listWords(items: string[], max = 5): string {
  const list = items.length > max ? [...items.slice(0, max), `${items.length - max} more`] : items;
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A card title inside a sentence: "Who's in for Saturday dinner?" reads as "Who's in for Saturday dinner". */
const named = (title: string) => title.trim().replace(/[?.!:;]+$/, "");

function card<K extends Card["kind"]>(group: Group, id: string | null, kinds: K[]) {
  const found = id ? group.cards.find((c) => c.id === id) : undefined;
  return found && (kinds as string[]).includes(found.kind) ? (found as Extract<Card, { kind: K }>) : undefined;
}

function one(block: ReplyBlock, group: Group, me: MemberId, now: number, before: Group | null): string {
  const names = (ids: string[]) => ids.map((id) => nameOf(group.members, id, me).replace(/^You$/, "you"));
  switch (block.view) {
    case "say":
      return block.text;

    case "who_is_left": {
      const open = group.cards.filter((c) => isAnswerable(c) && !isDone(c, now) && (!block.cardId || c.id === block.cardId));
      if (block.cardId && open[0]) {
        const waiting = waitingOn(open[0], group.members).map((m) => m.id);
        return waiting.length
          ? `Still waiting on ${listWords(names(waiting))} for ${named(open[0].title)}.`
          : `Everyone has answered ${named(open[0].title)}.`;
      }
      const counts = group.members
        .map((m) => ({ id: m.id, n: open.filter((c) => waitingOn(c, group.members).some((w) => w.id === m.id)).length }))
        .filter((r) => r.n > 0)
        .sort((a, b) => b.n - a.n);
      if (counts.length === 0) return "Everyone has answered everything.";
      return `Still to answer: ${listWords(counts.map((r) => `${names([r.id])[0]} on ${plural(r.n, "card")}`), 4)}.`;
    }

    case "tally": {
      const c = card(group, block.cardId, ["poll", "when"]);
      if (!c) return "";
      const tally = (c.kind === "poll" ? pollTally(c) : whenTally(c)).slice().sort((a, b) => b.count - a.count);
      if (tally.every((t) => t.count === 0)) return `Nobody has answered ${named(c.title)} yet.`;
      const top = tally[0];
      const tied = tally.filter((t) => t.count === top.count);
      const lead =
        tied.length > 1
          ? `${listWords(tied.map((t) => t.label))} are tied on ${plural(top.count, "vote")}`
          : `${top.label} leads with ${plural(top.count, "vote")}`;
      const next = tally.find((t) => t.count < top.count && t.count > 0);
      return `For ${named(c.title)}, ${lead}${next ? `, then ${next.label} with ${next.count}` : ""}.`;
    }

    case "headcount": {
      const c = card(group, block.cardId, ["rsvp"]);
      if (!c) return "";
      const by = (v: string) => Object.entries(c.responses).filter(([, x]) => x === v).map(([id]) => id);
      const inn = by("in");
      const maybe = by("maybe");
      const out = by("out");
      const none = waitingOn(c, group.members).map((m) => m.id);
      const parts = [
        inn.length ? `${inn.length} in: ${listWords(names(inn))}` : "nobody in yet",
        maybe.length ? `${maybe.length} maybe` : "",
        out.length ? `${out.length} can't make it` : "",
        none.length ? `no answer from ${listWords(names(none))}` : "",
      ].filter(Boolean);
      return `${named(c.title)}: ${parts.join(", ")}.`;
    }

    case "settle": {
      const splits = group.cards.filter(
        (c): c is Extract<Card, { kind: "split" }> => c.kind === "split" && (!block.cardId || c.id === block.cardId),
      );
      const bills = group.cards.filter(
        (c): c is Extract<Card, { kind: "bill" }> => c.kind === "bill" && (!block.cardId || c.id === block.cardId),
      );
      if (splits.length === 0 && bills.length === 0) return "There are no shared costs on the board.";
      const fromSplits = splits.map((c) => {
        const t = settleUp(c, group.members);
        if (t.length === 0) return `${named(c.title)}: everyone is square.`;
        const lines = t.slice(0, 4).map((x) => {
          const from = names([x.from])[0];
          return `${from} ${from === "you" ? "pay" : "pays"} ${names([x.to])[0]} ${money(x.cents, group.currency)}`;
        });
        return `${named(c.title)}: ${listWords(lines, 4)}${t.length > 4 ? `, and ${t.length - 4} more` : ""}.`;
      });
      const fromBills = bills.map((c) => {
        if (!c.paidBy) return `${named(c.title)}: nobody has said they paid yet.`;
        const owing = billSummary(c).shares.filter((x) => x.member !== c.paidBy);
        if (owing.length === 0) return `${named(c.title)}: nobody owes anything yet.`;
        const payer = names([c.paidBy])[0];
        const lines = owing.slice(0, 4).map((x) => {
          const from = names([x.member])[0];
          return `${from} ${from === "you" ? "owe" : "owes"} ${payer} ${money(x.totalCents, group.currency)}`;
        });
        return `${named(c.title)}: ${listWords(lines, 4)}${owing.length > 4 ? `, and ${owing.length - 4} more` : ""}.`;
      });
      return [...fromSplits, ...fromBills].join(" ");
    }

    case "unclaimed": {
      const c = card(group, block.cardId, ["bring", "todos"]);
      if (!c) return "";
      const free = c.kind === "bring" ? c.items.filter((i) => !i.by) : c.items.filter((i) => !i.by && !i.done);
      return free.length
        ? `Nobody has taken ${listWords(free.map((i) => i.label))} on ${named(c.title)}.`
        : `Everything on ${named(c.title)} is taken.`;
    }

    case "agenda": {
      const all = planSummaries(group, now, { id: me, word: "you" });
      const wanted = block.plan?.trim().toLowerCase();
      const chosen = (wanted ? all.filter((p) => p.name.toLowerCase() === wanted) : []).concat(
        wanted ? [] : all.filter((p) => p.name),
      )[0];
      if (!chosen) return "There are no plans on the board yet.";
      const facts = chosen.facts.slice(0, 4).map((f) => `${f.label.toLowerCase()}, ${f.value}`);
      const open = chosen.open.length ? ` ${plural(chosen.open.length, "thing is", "things are")} still open.` : "";
      return `${chosen.name}: ${facts.join("; ")}.${open}`;
    }

    case "needs_me": {
      const cards = group.cards.filter((c) => needsYou(c, me, now));
      return cards.length
        ? `${plural(cards.length, "card needs", "cards need")} you: ${listWords(cards.map((c) => named(c.title)), 4)}.`
        : "Nothing needs you. You're all caught up.";
    }

    case "catch_up": {
      const changes = before ? changesSince(before, group, me) : [];
      if (changes.length === 0) return "Nothing new since you last looked.";
      const lines = changes.slice(0, 4).map((c) => `${c.who ? names([c.who])[0] : ""} ${c.text}`.trim());
      const more = changes.length > 4 ? `, and ${changes.length - 4} more` : "";
      return `Since you last looked: ${listWords(lines, 4)}${more}.`;
    }
  }
}

/** The whole spoken answer, in the order the views were given. */
export function speakReply(reply: ReplyBlock[], group: Group, me: MemberId, now: number, before: Group | null = null): string {
  return reply
    .map((block) => one(block, group, me, now, before))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
