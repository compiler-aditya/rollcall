import { money } from "../money";
import type { ActionBody } from "../reducer";
import { isDone } from "../selectors";
import type { Card, Group, MemberId } from "../types";
import type { Answer, BoardCard } from "./schema";

/**
 * Answering by voice or by typing: "I'm in", "vote tacos", "I'll bring
 * drinks". An answer names a card and what to do on it. Nothing here trusts
 * where the answer came from: each one is checked against the real board
 * before it becomes an action, so a wrong id or a closed poll does nothing.
 */

/** The open cards a person could be answering, cut down to what's needed to match them. */
export function boardFor(group: Group, now: number): BoardCard[] {
  const out: BoardCard[] = [];
  for (const card of group.cards) {
    if (isDone(card, now)) continue;
    const base = { id: card.id, kind: card.kind, title: card.title.slice(0, 140) };
    if (card.kind === "poll") out.push({ ...base, options: card.options.map((o) => ({ id: o.id, label: o.label })) });
    else if (card.kind === "bring") out.push({ ...base, options: card.items.map((i) => ({ id: i.id, label: i.label, taken: Boolean(i.by) })) });
    else if (card.kind === "todos") {
      out.push({ ...base, options: card.items.filter((i) => !i.done).map((i) => ({ id: i.id, label: i.label, taken: Boolean(i.by) })) });
    } else if (
      card.kind === "rsvp" ||
      card.kind === "question" ||
      card.kind === "note" ||
      card.kind === "chipin" ||
      // Listed so a question about the board ("who owes what?", "which day is winning?") can point at them.
      card.kind === "when" ||
      card.kind === "split"
    ) {
      out.push(base);
    }
    if (out.length >= 24) break;
  }
  return out;
}

export interface Done {
  actions: ActionBody[];
  /** What happened, in a few words, for the toast and the spoken reply. */
  said: string[];
}

/** Turn answers into actions, dropping any that don't fit the board as it is now. */
export function answersToActions(group: Group, me: MemberId, answers: Answer[], newId: () => string): Done {
  const actions: ActionBody[] = [];
  const said: string[] = [];
  const find = <K extends Card["kind"]>(id: string, ...kinds: K[]) => {
    const card = group.cards.find((c) => c.id === id);
    return card && (kinds as string[]).includes(card.kind) ? (card as Extract<Card, { kind: K }>) : undefined;
  };

  for (const answer of answers.slice(0, 8)) {
    switch (answer.do) {
      case "vote": {
        const card = find(answer.cardId, "poll");
        const option = card?.options.find((o) => o.id === answer.optionId);
        if (!card || !option || card.closedAt !== undefined) break;
        // Voting for the same thing twice would take the vote back.
        if (card.votes[me] !== option.id) actions.push({ type: "poll.vote", cardId: card.id, optionId: option.id });
        said.push(`Voted ${option.label}`);
        break;
      }
      case "rsvp": {
        const card = find(answer.cardId, "rsvp");
        if (!card) break;
        if (card.responses[me] !== answer.value) actions.push({ type: "rsvp.set", cardId: card.id, value: answer.value });
        const word = answer.value === "in" ? "You're in" : answer.value === "out" ? "You're out" : "You're a maybe";
        said.push(`${word} for ${card.title.replace(/\?$/, "").replace(/^who'?s in for\s+/i, "")}`);
        break;
      }
      case "claim": {
        const card = find(answer.cardId, "bring", "todos");
        const item = card?.items.find((i) => i.id === answer.itemId);
        if (!card || !item || item.by) break;
        actions.push({ type: card.kind === "bring" ? "bring.claim" : "todos.claim", cardId: card.id, itemId: item.id });
        said.push(card.kind === "bring" ? `You're bringing ${item.label}` : `"${item.label}" is yours`);
        break;
      }
      case "add_item": {
        const card = find(answer.cardId, "bring", "todos");
        const label = answer.label.trim().replace(/\s+/g, " ").slice(0, 60);
        if (!card || !label) break;
        const itemId = newId();
        if (card.kind === "bring") {
          actions.push({ type: "bring.add", cardId: card.id, itemId, label });
          if (answer.claim) actions.push({ type: "bring.claim", cardId: card.id, itemId });
        } else {
          actions.push({ type: "todos.add", cardId: card.id, itemId, label });
          if (answer.claim) actions.push({ type: "todos.claim", cardId: card.id, itemId });
        }
        said.push(answer.claim && card.kind === "bring" ? `You're bringing ${label}` : `Added ${label}`);
        break;
      }
      case "answer": {
        const card = find(answer.cardId, "question");
        const text = answer.text.trim().slice(0, 280);
        if (!card || !text) break;
        actions.push({ type: "question.answer", cardId: card.id, text });
        said.push("Answer saved");
        break;
      }
      case "ack": {
        const card = find(answer.cardId, "note");
        if (!card || card.seenBy.includes(me)) break;
        actions.push({ type: "note.ack", cardId: card.id });
        said.push(`Marked "${card.title}" as seen`);
        break;
      }
      case "pledge": {
        const card = find(answer.cardId, "chipin");
        const cents = Math.round(answer.amount * 100);
        if (!card || !Number.isFinite(cents) || cents <= 0) break;
        actions.push({ type: "chipin.pledge", cardId: card.id, cents });
        said.push(`You're in for ${money(cents, group.currency)}`);
        break;
      }
    }
  }
  return { actions, said };
}

const STOP = new Set("a an the for to of in on at and or is are i im i'm ill i'll me my we our us it this that with who whos who's what".split(" "));
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));

/** How many of the text's words appear in the label. */
function overlap(text: string[], label: string): number {
  const have = new Set(words(label));
  return text.filter((w) => have.has(w)).length;
}

/** The card that best matches what was said. With only one candidate, that one. */
function best<T extends Card>(cards: T[], said: string[]): T | undefined {
  if (cards.length <= 1) return cards[0];
  const scored = cards.map((card) => ({ card, score: overlap(said, card.title) })).sort((a, b) => b.score - a.score);
  // Two cards that match equally well means we don't know which one was meant.
  if (scored[0].score === 0 || scored[0].score === scored[1].score) return undefined;
  return scored[0].card;
}

/**
 * The no-AI version: spot the few things people say most often. It only
 * answers when it is sure which card was meant. Anything else returns nothing,
 * and the sentence is treated as a request for a new card instead.
 */
export function answersFromText(input: string, group: Group, now: number): Answer[] {
  const text = input.trim().toLowerCase().replace(/[’`]/g, "'");
  if (!text || text.length > 200) return [];
  const said = words(text);
  const open = group.cards.filter((c) => !isDone(c, now));

  const rsvp: "in" | "out" | "maybe" | null =
    /\b(i'?m out|i am out|count me out|can'?t make it|i can'?t (?:come|make it|go)|not coming|i'?m not (?:coming|in))\b/.test(text)
      ? "out"
      : /\b(i'?m in\b|i am in\b|count me in|i'?m coming|i'?ll be there|i can make it|i'?m down\b)/.test(text)
        ? "in"
        : /\b(i'?m a maybe|maybe for me|put me (?:down )?as (?:a )?maybe|i might (?:come|make it))\b/.test(text)
          ? "maybe"
          : null;
  if (rsvp) {
    const card = best(open.filter((c) => c.kind === "rsvp"), said);
    return card ? [{ do: "rsvp", cardId: card.id, value: rsvp }] : [];
  }

  const bring = text.match(/\bi(?:'ll| will| can| could)? (?:bring|get|grab|take care of) (?:the |some |a |an )?(.+)$/);
  if (bring) {
    const what = bring[1].replace(/[.!]+$/, "").trim();
    const lists = open.filter((c) => c.kind === "bring");
    const target = words(what);
    for (const card of lists) {
      if (card.kind !== "bring") continue;
      const item = card.items.find((i) => !i.by && overlap(target, i.label) > 0);
      if (item) return [{ do: "claim", cardId: card.id, itemId: item.id }];
    }
    if (lists.length === 1 && what) return [{ do: "add_item", cardId: lists[0].id, label: what[0].toUpperCase() + what.slice(1), claim: true }];
    return [];
  }

  const vote = text.match(/\b(?:i )?(?:vote|voting|my vote is|i pick|i choose|i'?d go (?:with|for)|put me down for)(?: for| on)? (?:the )?(.+)$/);
  if (vote) {
    const target = words(vote[1]);
    const hits: Answer[] = [];
    for (const card of open) {
      if (card.kind !== "poll") continue;
      const option = card.options.find((o) => overlap(target, o.label) > 0);
      if (option) hits.push({ do: "vote", cardId: card.id, optionId: option.id });
    }
    return hits.length === 1 ? hits : [];
  }

  return [];
}
