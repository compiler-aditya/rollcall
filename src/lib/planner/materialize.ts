import { addDays, atTime, dayKey, HOUR } from "../time";
import type { Card, Group, Member, MemberId, Suggestion } from "../types";
import type { Draft, DraftKind, PlanDraft, Said } from "./schema";

/**
 * Turn a draft into real cards. This is where code, not the model, decides
 * everything that must be true: ids, who created the card, which real
 * members go on a wheel, and that dates are in the future.
 */

export interface MaterializeContext {
  group: Pick<Group, "members" | "cards">;
  actor: MemberId;
  now: number;
  newId: () => string;
}

const tidy = (s: string, max: number) => s.trim().replace(/\s+/g, " ").slice(0, max);

function uniqueLabels(list: string[], max: number, maxLen = 60): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const label = tidy(raw, maxLen);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    out.push(label);
    if (out.length >= max) break;
  }
  return out;
}

function parseDate(iso: string | null | undefined): number | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : undefined;
}

/** A web address people can open, or null. Adds https:// when it was left off. */
export function cleanUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return null;
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.toString().slice(0, 500);
  } catch {
    return null;
  }
}

/**
 * The member a name in a chat refers to: their first name or full name, any
 * case. "Me", "I" and "You" are whoever is posting.
 */
export function memberNamed(members: Member[], name: string | null | undefined, actor?: MemberId): Member | undefined {
  const key = (name ?? "").trim().toLowerCase().replace(/[^\p{L}\p{N} .'-]/gu, "");
  if (!key) return undefined;
  if (actor && ["me", "i", "you", "myself"].includes(key)) return members.find((m) => m.id === actor);
  return (
    members.find((m) => m.short.toLowerCase() === key || m.name.toLowerCase() === key) ??
    members.find((m) => m.name.toLowerCase().split(" ")[0] === key.split(" ")[0])
  );
}

const RSVP_WORDS: Record<string, "in" | "maybe" | "out"> = {
  in: "in", yes: "in", going: "in", coming: "in",
  maybe: "maybe", "not sure": "maybe",
  out: "out", no: "out", "can't": "out", cant: "out", not: "out",
};

/** A ride answer in words: "drive", "drive 3", or "ride with Sam". */
export function rideWords(answer: string): { drive: number } | { with: string } | null {
  const text = answer.trim().toLowerCase();
  const drive = text.match(/^(?:drive|driving|can drive|i can drive)(?:\D*(\d))?/);
  if (drive) return { drive: drive[1] ? Math.min(8, Math.max(1, Number(drive[1]))) : 3 };
  const ride = text.match(/^(?:ride|riding|seat)(?: with| in)? (.+?)(?:'s car)?$/);
  return ride ? { with: ride[1] } : null;
}

/**
 * What people said in the chat, checked against the card it is about: a known
 * member, and an answer this card can take. Everything else is dropped. These
 * stay suggestions; they never count until each person confirms their own.
 */
export function suggestionsFor(card: Card, said: Said[] | undefined, members: Member[], actor: MemberId): Suggestion[] | undefined {
  if (!said?.length) return undefined;
  const out: Suggestion[] = [];
  const label = (list: { label: string }[], answer: string) =>
    list.find((o) => o.label.toLowerCase() === answer.trim().toLowerCase())?.label;
  for (const s of said.slice(0, 24)) {
    const who = memberNamed(members, s.who, actor);
    const quote = tidy(s.quote, 240);
    if (!who || !quote) continue;
    let answer: string | undefined;
    switch (card.kind) {
      case "poll":
        answer = label(card.options, s.answer);
        break;
      case "when":
        answer = label(card.slots, s.answer);
        break;
      case "rsvp":
        answer = RSVP_WORDS[s.answer.trim().toLowerCase()];
        break;
      case "bring":
        // Something not on the list yet is fine: confirming adds it.
        answer = label(card.items, s.answer) ?? (tidy(s.answer, 60) || undefined);
        break;
      case "todos":
        answer = label(card.items, s.answer);
        break;
      case "rides":
        answer = rideWords(s.answer) ? tidy(s.answer, 60) : undefined;
        break;
      case "question":
        answer = tidy(s.answer, 120) || undefined;
        break;
      case "chipin": {
        const amount = Number(s.answer.replace(/[^\d.]/g, ""));
        answer = Number.isFinite(amount) && amount > 0 ? String(amount) : undefined;
        break;
      }
    }
    if (!answer) continue;
    // One answer per person, except where a card takes several (times, items).
    const several = card.kind === "when" || card.kind === "bring" || card.kind === "todos";
    const same = out.findIndex((o) => o.who === who.id && (!several || o.answer === answer));
    if (same >= 0) out.splice(same, 1);
    out.push({ who: who.id, answer, quote });
  }
  return out.length ? out : undefined;
}

/** Why a draft can't be posted yet, or null if it's fine. Shown in the preview. */
export function draftProblem(draft: Draft, now: number): string | null {
  if (!draft.title.trim()) return "Give it a title";
  switch (draft.kind) {
    case "poll":
      return uniqueLabels(draft.options, 8).length < 2 ? "A poll needs at least two options" : null;
    case "when":
      return uniqueLabels(draft.slots, 8).length < 2 ? "Add at least two times to choose from" : null;
    case "wheel":
      return draft.source === "custom" && uniqueLabels(draft.names, 12).length < 2
        ? "A wheel needs at least two names"
        : null;
    case "countdown": {
      const at = parseDate(draft.at);
      if (at === undefined) return "Pick a date and time";
      return at <= now ? "Pick a time in the future" : null;
    }
    case "note":
      return draft.body.trim() ? null : "Write the note";
    case "place":
      return draft.address.trim() ? null : "Add the place or address";
    case "link":
      return cleanUrl(draft.url) ? null : "Add a web address, like example.com";
    case "chipin":
      return Number.isFinite(draft.goal) && draft.goal > 0 ? null : "Set how much to collect";
    case "bill":
      return draft.items.some((i) => i.label.trim() && Number.isFinite(i.amount) && i.amount > 0) ? null : "Add at least one item with a price";
    default:
      return null;
  }
}

export function materialize(plan: PlanDraft, ctx: MaterializeContext): Card[] {
  const { group, actor, now, newId } = ctx;
  const planName = plan.plan ? tidy(plan.plan, 40) : undefined;
  const drafts = plan.cards.filter((d) => draftProblem(d, now) === null);

  // If the plan has an event time, polls close two hours before it.
  const eventAt = drafts
    .map((d) => (d.kind === "countdown" ? parseDate(d.at) : undefined))
    .find((at) => at !== undefined);
  const defaultCloses = eventAt
    ? Math.max(now + HOUR, eventAt - 2 * HOUR)
    : atTime(addDays(now, 2), 20);
  const closes = (iso: string | null) => {
    const at = parseDate(iso);
    return at !== undefined && at > now ? at : defaultCloses;
  };

  const cards: Card[] = [];
  for (const draft of drafts) {
    const base = {
      id: newId(),
      title: tidy(draft.title, 100),
      plan: planName,
      createdBy: actor,
      createdAt: now,
    };

    const before = cards.length;
    switch (draft.kind) {
      case "poll":
        cards.push({
          ...base,
          kind: "poll",
          options: uniqueLabels(draft.options, 8).map((label) => ({ id: newId(), label })),
          votes: {},
          closesAt: closes(draft.closesAt),
        });
        break;

      case "when":
        cards.push({
          ...base,
          kind: "when",
          slots: uniqueLabels(draft.slots, 8).map((label) => ({ id: newId(), label })),
          picks: {},
          closesAt: closes(draft.closesAt),
        });
        break;

      case "wheel": {
        let names: string[];
        if (draft.source === "custom") {
          names = uniqueLabels(draft.names, 12, 24);
        } else {
          // Names come from the real member list, or the real Yes list.
          const everyone = group.members.map((m) => m.short);
          names = everyone;
          if (draft.source === "going") {
            const rsvp = group.cards.find(
              (c) => c.kind === "rsvp" && (!planName || c.plan === planName),
            );
            if (rsvp && rsvp.kind === "rsvp") {
              const yes = group.members.filter((m) => rsvp.responses[m.id] === "in").map((m) => m.short);
              if (yes.length >= 2) names = yes;
            }
          }
        }
        if (names.length >= 2) cards.push({ ...base, kind: "wheel", names });
        break;
      }

      case "rsvp":
        cards.push({ ...base, kind: "rsvp", responses: {} });
        break;

      case "countdown":
        cards.push({
          ...base,
          kind: "countdown",
          at: parseDate(draft.at)!,
          label: draft.label ? tidy(draft.label, 40) : undefined,
        });
        break;

      case "bring":
        cards.push({
          ...base,
          kind: "bring",
          items: uniqueLabels(draft.items, 30).map((label) => ({ id: newId(), label })),
        });
        break;

      case "todos":
        cards.push({
          ...base,
          kind: "todos",
          items: uniqueLabels(draft.items, 30, 80).map((label) => ({ id: newId(), label, done: false })),
        });
        break;

      case "itinerary":
        cards.push({
          ...base,
          kind: "itinerary",
          stops: draft.stops
            .filter((s) => s.label.trim())
            .slice(0, 12)
            .map((s) => ({ id: newId(), time: tidy(s.time, 20), label: tidy(s.label, 80) })),
        });
        break;

      case "split":
        cards.push({
          ...base,
          kind: "split",
          expenses: draft.expenses
            .filter((e) => e.label.trim() && Number.isFinite(e.amount) && e.amount > 0)
            // Paid by someone who isn't in the group: left out, never put on whoever is posting.
            .filter((e) => !e.paidBy || memberNamed(group.members, e.paidBy, actor))
            .slice(0, 12)
            .map((e) => ({
              id: newId(),
              by: e.paidBy ? memberNamed(group.members, e.paidBy, actor)!.id : actor,
              label: tidy(e.label, 60),
              cents: Math.round(e.amount * 100),
            })),
        });
        break;

      case "note":
        cards.push({ ...base, kind: "note", body: tidy(draft.body, 400), seenBy: [actor] });
        break;

      case "question":
        cards.push({ ...base, kind: "question", answers: {} });
        break;

      case "checkin":
        cards.push({
          ...base,
          kind: "checkin",
          startDay: dayKey(now),
          days: Math.min(31, Math.max(2, Math.round(draft.days))),
          checks: {},
        });
        break;

      case "photos":
        cards.push({
          ...base,
          kind: "photos",
          prompt: draft.prompt ? tidy(draft.prompt, 80) : undefined,
          photos: [],
        });
        break;

      case "place":
        cards.push({
          ...base,
          kind: "place",
          address: tidy(draft.address, 160),
          note: draft.note ? tidy(draft.note, 200) || undefined : undefined,
        });
        break;

      case "link":
        cards.push({
          ...base,
          kind: "link",
          url: cleanUrl(draft.url)!,
          note: draft.note ? tidy(draft.note, 200) || undefined : undefined,
        });
        break;

      case "rides":
        cards.push({ ...base, kind: "rides", rides: [] });
        break;

      case "chipin":
        cards.push({
          ...base,
          kind: "chipin",
          goalCents: Math.min(100_000_00, Math.round(draft.goal * 100)),
          pledges: {},
        });
        break;

      case "bill": {
        const items = draft.items
          .filter((i) => i.label.trim() && Number.isFinite(i.amount) && i.amount >= 0)
          .slice(0, 60)
          .map((i) => ({ id: newId(), label: tidy(i.label, 80), cents: Math.min(100_000_00, Math.round(i.amount * 100)), by: [] }));
        const extra = Number.isFinite(draft.extra) ? Math.max(0, Math.round(draft.extra * 100)) : 0;
        cards.push({
          ...base,
          kind: "bill",
          items,
          extraCents: Math.min(100_000_00, extra),
          paidBy: memberNamed(group.members, draft.paidBy, actor)?.id,
          place: draft.place ? tidy(draft.place, 120) || undefined : undefined,
        });
        break;
      }
    }
    // What people already said in the chat rides along as suggestions, never as answers.
    if (cards.length > before && "said" in draft) {
      const made = cards[cards.length - 1];
      const fromChat = suggestionsFor(made, draft.said, group.members, actor);
      if (fromChat) cards[cards.length - 1] = { ...made, fromChat };
    }
  }
  return cards;
}

/** A starting draft for "Make a card yourself". */
export function blankDraft(kind: DraftKind, now: number): Draft {
  switch (kind) {
    case "poll":
      return { kind, title: "", options: ["", ""], closesAt: null };
    case "when":
      return { kind, title: "", slots: ["", ""], closesAt: null };
    case "wheel":
      return { kind, title: "", source: "members", names: [] };
    case "rsvp":
      return { kind, title: "" };
    case "countdown":
      return { kind, title: "", at: new Date(atTime(addDays(now, 7), 19)).toISOString(), label: null };
    case "bring":
      return { kind, title: "What are we bringing?", items: [""] };
    case "todos":
      return { kind, title: "", items: [""] };
    case "itinerary":
      return { kind, title: "", stops: [{ time: "", label: "" }] };
    case "split":
      return { kind, title: "", expenses: [] };
    case "note":
      return { kind, title: "", body: "" };
    case "question":
      return { kind, title: "" };
    case "checkin":
      return { kind, title: "", days: 7 };
    case "photos":
      return { kind, title: "", prompt: null };
    case "place":
      return { kind, title: "", address: "", note: null };
    case "link":
      return { kind, title: "", url: "", note: null };
    case "rides":
      return { kind, title: "" };
    case "chipin":
      return { kind, title: "", goal: 50 };
    case "bill":
      return { kind, title: "Dinner bill", items: [{ label: "", amount: 0 }], extra: 0, paidBy: null, place: null };
  }
}
