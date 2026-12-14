import { BRAND } from "./brand";
import { money } from "./money";
import { answeredBy, billSummary, chipinTotal, isClosed, isDone, pollLeaders, splitTotal, waitingOn, whenBest } from "./selectors";
import { fmtDate, fmtTime, listNames } from "./time";
import type { Card, Group, Member, MemberId } from "./types";

/**
 * Messages for the group chat. Rollcall has no way to reach people by itself
 * (no accounts, no email), so the chat is how anyone finds out a card needs
 * them. Each message is a line or two that makes sense on its own, followed
 * by a link that opens straight on the card.
 *
 * A card nobody has answered yet reads as an invitation. Once some people
 * have answered, the same card reads as a nudge: who has, and who hasn't.
 */

export interface ChatMessage {
  /** What to say. The link goes on its own line after this. */
  text: string;
  /** The last line before the link, e.g. "Vote here:". */
  ask: string;
}

/**
 * Names as the sender would write them in the chat: themselves as "me", last.
 * A nudge is for the people it names, so everyone is named, up to six.
 */
export function chatNames(members: Member[], me: MemberId): string {
  const others = members.filter((m) => m.id !== me).map((m) => m.short);
  const all = members.some((m) => m.id === me) ? [...others, "me"] : others;
  if (all.length <= 2) return all.join(" and ");
  if (all.length > 6) return `${all.slice(0, 5).join(", ")} and ${all.length - 5} others`;
  return `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
}

const quoted = (title: string) => `"${title.replace(/"/g, "'")}"`;

function progress(card: Card, group: Group, me: MemberId, verb: string): string | null {
  const answered = answeredBy(card)?.length ?? 0;
  const waiting = waitingOn(card, group.members);
  if (answered === 0 || waiting.length === 0) return null;
  return `${answered} of ${group.members.length} ${verb} on ${quoted(card.title)}. Waiting on ${chatNames(waiting, me)}.`;
}

/** What to send about one card. */
export function cardMessage(card: Card, group: Group, me: MemberId, now: number): ChatMessage {
  const title = card.title;
  const everyone = group.members.length > 1 && waitingOn(card, group.members).length === 0;

  switch (card.kind) {
    case "poll": {
      if (isClosed(card)) {
        const winner = card.options.find((o) => o.id === card.winnerId)?.label;
        return { text: winner ? `${quoted(title)} is decided: ${winner}.` : `${quoted(title)} is closed.`, ask: "See it here:" };
      }
      const leader = pollLeaders(card)[0];
      if (everyone && leader) return { text: `Everyone has voted on ${quoted(title)}. ${leader.label} is ahead.`, ask: "See it here:" };
      return { text: progress(card, group, me, "voted") ?? title, ask: "Vote here:" };
    }
    case "when": {
      const best = whenBest(card);
      if (isClosed(card)) return { text: best ? `${quoted(title)} is decided: ${best.label}.` : `${quoted(title)} is closed.`, ask: "See it here:" };
      if (everyone && best) return { text: `Everyone has answered ${quoted(title)}. ${best.label} works best.`, ask: "See it here:" };
      return { text: progress(card, group, me, "answered") ?? title, ask: "Pick what works for you:" };
    }
    case "rsvp": {
      const yes = group.members.filter((m) => card.responses[m.id] === "in").length;
      if (everyone) return { text: `Everyone has answered ${quoted(title)}. ${yes} in.`, ask: "See who's in:" };
      return { text: progress(card, group, me, "answered") ?? title, ask: "Say if you're in:" };
    }
    case "question":
      return { text: progress(card, group, me, "answered") ?? title, ask: "Answer here:" };
    case "note": {
      const waiting = waitingOn(card, group.members);
      const seen = card.seenBy.length > 1 && waiting.length > 0 ? ` Still to see it: ${chatNames(waiting, me)}.` : "";
      return { text: `${title}: ${card.body}${seen}`, ask: "Tap Got it here:" };
    }
    case "bring": {
      const open = card.items.filter((i) => !i.by).map((i) => i.label);
      if (card.items.length === 0) return { text: title, ask: "Add what you're bringing:" };
      if (open.length === 0) return { text: `${title} Everything is covered.`, ask: "See the list:" };
      return { text: `${title} Still needed: ${listNames(open)}.`, ask: "Claim something here:" };
    }
    case "todos": {
      const open = card.items.filter((i) => !i.done && !i.by).map((i) => i.label);
      if (open.length === 0) return { text: `${title}: every task has someone.`, ask: "See the list:" };
      return { text: `${title}. Nobody has taken: ${listNames(open)}.`, ask: "Grab one here:" };
    }
    case "chipin": {
      const total = chipinTotal(card);
      const reached = total >= card.goalCents;
      return {
        text: `${title}: ${money(total, group.currency)} of ${money(card.goalCents, group.currency)}${reached ? ". We made it." : " so far."}`,
        ask: reached ? "See it here:" : "Chip in here:",
      };
    }
    case "rides": {
      const seats = card.rides.reduce((n, r) => n + Math.max(0, r.seats - r.riders.length), 0);
      if (card.rides.length === 0) return { text: `${title} No cars yet.`, ask: "If you can drive, say so here:" };
      return {
        text: `${title} ${seats === 0 ? "Every seat is taken." : `${seats} ${seats === 1 ? "seat" : "seats"} open.`}`,
        ask: seats === 0 ? "Offer another car here:" : "Take a seat here:",
      };
    }
    case "place":
      return { text: `${title}: ${card.address}`, ask: "Map and details:" };
    case "link":
      return { text: card.note ? `${title}. ${card.note}` : title, ask: "Open it here:" };
    case "countdown":
      return { text: `${title} is ${fmtDate(card.at)} at ${fmtTime(card.at)}.`, ask: "See the plan:" };
    case "itinerary":
      return { text: title, ask: "See the schedule:" };
    case "split":
      return { text: `${title}: ${money(splitTotal(card), group.currency)} so far.`, ask: "Add what you paid:" };
    case "bill": {
      const sum = billSummary(card);
      const open = card.items.filter((i) => i.by.length === 0).map((i) => i.label);
      const payer = group.members.find((m) => m.id === card.paidBy);
      const paid = payer ? ` ${payer.id === me ? "I" : payer.short} paid.` : "";
      if (open.length === 0) return { text: `${title}: ${money(sum.totalCents, group.currency)}, every item is claimed.${paid}`, ask: "See what you owe:" };
      return { text: `${title}: ${money(sum.totalCents, group.currency)}.${paid} Nobody has claimed ${listNames(open.slice(0, 6))} yet.`, ask: "Tap what you had:" };
    }
    case "checkin":
      return { text: title, ask: isDone(card, now) ? "See how it went:" : "Check in today:" };
    case "photos":
      return { text: title, ask: "Add your photos:" };
    case "wheel":
      return card.result === undefined
        ? { text: title, ask: "Spin it here:" }
        : { text: `${title} The wheel says: ${card.result}.`, ask: "See it here:" };
  }
}

/** One message covering everything on the board that is still waiting on someone. */
export function groupNudge(group: Group, me: MemberId, now: number): ChatMessage {
  const lines: string[] = [];
  for (const card of group.cards) {
    if (isDone(card, now)) continue;
    if (card.kind === "bring") {
      const open = card.items.filter((i) => !i.by).length;
      if (open) lines.push(`• ${card.title}: ${open} still ${open === 1 ? "needs" : "need"} someone`);
      continue;
    }
    if (card.kind === "todos") {
      const open = card.items.filter((i) => !i.done && !i.by).length;
      if (open) lines.push(`• ${card.title}: ${open} ${open === 1 ? "task" : "tasks"} with nobody on ${open === 1 ? "it" : "them"}`);
      continue;
    }
    const waiting = waitingOn(card, group.members);
    if (waiting.length > 0 && waiting.length < group.members.length) {
      lines.push(`• ${card.title}: waiting on ${chatNames(waiting, me)}`);
    } else if (waiting.length > 0 && card.kind !== "note") {
      lines.push(`• ${card.title}: nobody has answered yet`);
    }
    if (lines.length >= 8) break;
  }
  if (lines.length === 0) return { text: `All caught up in ${group.name}. Nothing is waiting on anyone.`, ask: "The board:" };
  return { text: `Still open in ${group.name}:\n${lines.join("\n")}`, ask: "Answer here:" };
}

export function inviteMessage(group: Group): ChatMessage {
  return { text: `Join ${group.name} on ${BRAND.name}. It's where we plan things.`, ask: "No account needed:" };
}

/** The whole message as it lands in the chat. */
export function withLink(message: ChatMessage, url: string): string {
  return `${message.text}\n${message.ask} ${url}`;
}

/** Opens WhatsApp with the message ready, and lets the person pick the chat. */
export function whatsappUrl(message: ChatMessage, url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(withLink(message, url))}`;
}

/** Opens Telegram's share screen with the link and the message. */
export function telegramUrl(message: ChatMessage, url: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(`${message.text}\n${message.ask}`)}`;
}
