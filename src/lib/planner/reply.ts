import { isAnswerable, isDone } from "../selectors";
import type { Group } from "../types";
import type { ReplyBlock } from "./schema";

/**
 * The built-in way to answer a question about the board, used when there is
 * no AI. It only recognises a handful of common questions, and it only picks
 * which views to show: the views read every name and number from the board.
 */

const WHO_IS_LEFT =
  /\bwho\b.*\b(hasn'?t|has not|haven'?t|still (needs?|has) to|didn'?t)\b|\bwho'?s (left|missing)\b|\bwho is (left|missing)\b|\bwaiting on\b|\bwho do we need\b/i;
const SETTLE = /\bwho owes\b|\b(what|how much) do (i|we) owe\b|\bsettle up\b|\bwho pays\b|\bwho should pay\b/i;
const AGENDA = /\bwhat'?s the plan\b|\bwhat is the plan\b|\bthe plan (for|so far)\b|\bsummar(y|ise|ize)\b|\brecap\b|\bwhere are we\b|\bstatus\b/i;
const NEEDS_ME =
  /\bwhat (do|should) i (still )?(need|have) to\b|\bwhat needs me\b|\banything (for|from) me\b|\bwhat'?s waiting on me\b|\bwhat am i missing\b/i;
const TALLY = /\b(what|who|which)'?s? (is )?(winning|ahead|leading)\b|\b(the )?(tally|vote count|results?)\b|\bhow'?s the vote\b/i;
const HEADCOUNT = /\bwho'?s coming\b|\bwho is coming\b|\bhead ?count\b|\bhow many (are |people )?(coming|in)\b/i;
const CATCH_UP =
  /\bwhat (did|have) i miss(ed)?\b|\bcatch me up\b|\bwhat'?s new\b|\banything new\b|\bwhat (has )?happened\b|\bwhile i was (away|gone|out)\b|\bwhat changed\b/i;
const UNCLAIMED = /\bwhat'?s (left|still needed|unclaimed)\b|\bwhat (do we|is) still (need|needed)\b|\bwhat hasn'?t been (taken|claimed)\b/i;

/**
 * The open card of a kind that the sentence most plausibly means: the one
 * whose title or plan name it echoes, else the first of the kinds as listed
 * (so "what's winning?" prefers a poll to a when-works card).
 */
function pick<K extends Group["cards"][number]["kind"]>(group: Group, now: number, sentence: string, kinds: K[]) {
  const open = group.cards.filter((c) => (kinds as string[]).includes(c.kind) && !isDone(c, now));
  if (open.length <= 1) return open[0];
  const words = new Set(sentence.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const scored = open
    .map((card) => ({
      card,
      score: (`${card.title} ${card.plan ?? ""}`.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => words.has(w))
        .length,
      order: (kinds as string[]).indexOf(card.kind),
    }))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  return scored[0].card;
}

/** Views that answer the sentence, or [] when it is not a question about the board. */
export function replyFromText(sentence: string, group: Group, now: number): ReplyBlock[] {
  const text = sentence.trim();
  if (!text) return [];

  if (CATCH_UP.test(text)) return [{ view: "catch_up" }];
  if (NEEDS_ME.test(text)) return [{ view: "needs_me" }];

  if (WHO_IS_LEFT.test(text)) {
    const open = group.cards.filter((c) => isAnswerable(c) && !isDone(c, now));
    return open.length > 0 ? [{ view: "who_is_left", cardId: null }] : [];
  }

  if (SETTLE.test(text)) {
    return group.cards.some((c) => c.kind === "split") ? [{ view: "settle", cardId: null }] : [];
  }

  if (TALLY.test(text)) {
    const card = pick(group, now, text, ["poll", "when"]);
    return card ? [{ view: "tally", cardId: card.id }] : [];
  }

  if (HEADCOUNT.test(text)) {
    const card = pick(group, now, text, ["rsvp"]);
    return card ? [{ view: "headcount", cardId: card.id }] : [];
  }

  if (UNCLAIMED.test(text)) {
    const card = pick(group, now, text, ["bring", "todos"]);
    return card ? [{ view: "unclaimed", cardId: card.id }] : [];
  }

  if (AGENDA.test(text)) {
    return group.cards.length > 0 ? [{ view: "agenda", plan: null }, { view: "who_is_left", cardId: null }] : [];
  }

  return [];
}
