import { describe, expect, it } from "vitest";
import { planToOpenUI, readPlan } from "../openui/codec";
import { rollcallSystemPrompt } from "../openui/spec";
import { boardFor } from "../planner/answers";
import { replyFromText } from "../planner/reply";
import type { ReplyBlock } from "../planner/schema";
import { demoGroup } from "../seed";

const now = new Date(2026, 11, 14, 16, 0).getTime();
const group = demoGroup(now);
const first = (kind: string) => group.cards.find((c) => c.kind === kind)!;

describe("replies to a question about the board", () => {
  it("round-trips every reply view through OpenUI Lang", () => {
    const reply: ReplyBlock[] = [
      { view: "say", text: "Here is where things stand." },
      { view: "who_is_left", cardId: null },
      { view: "who_is_left", cardId: "c1" },
      { view: "tally", cardId: "c1" },
      { view: "headcount", cardId: "c2" },
    ];
    const more: ReplyBlock[] = [
      { view: "settle", cardId: null },
      { view: "settle", cardId: "c3" },
      { view: "unclaimed", cardId: "c4" },
      { view: "agenda", plan: "Lake trip" },
      { view: "needs_me" },
    ];
    for (const blocks of [reply, more]) {
      const program = planToOpenUI({ plan: null, cards: [] }, [], blocks);
      expect(program.split("\n")[0]).toContain("root = Plan(null, [], [], [");
      const back = readPlan(program);
      expect(back.ok, program).toBe(true);
      expect(back.dropped, program).toBe(0);
      expect(back.reply, program).toEqual(blocks);
      expect(back.plan.cards).toEqual([]);
    }
  });

  it("carries no names, counts or amounts: a view only points at a card or a plan", () => {
    const program = planToOpenUI({ plan: null, cards: [] }, [], [
      { view: "tally", cardId: "c1" },
      { view: "settle", cardId: null },
    ]);
    expect(program).toBe('root = Plan(null, [], [], [view1, view2])\nview1 = Tally("c1")\nview2 = Settle(null)');
  });

  it("drops a view that needs a card but has none, and keeps the rest", () => {
    const back = readPlan('root = Plan(null, [], [], [a, b])\na = Tally("")\nb = NeedsMe()');
    expect(back.reply).toEqual([{ view: "needs_me" }]);
  });

  it("can mix a reply with a new card", () => {
    const back = readPlan(
      'root = Plan(null, [c], [], [v])\nc = Note("Reminder", "Bring cash")\nv = WhoIsLeft(null)',
    );
    expect(back.plan.cards.map((c) => c.kind)).toEqual(["note"]);
    expect(back.reply).toEqual([{ view: "who_is_left", cardId: null }]);
  });

  it("tells the model about every reply view and to keep numbers out of its words", () => {
    const prompt = rollcallSystemPrompt();
    for (const name of ["Say", "WhoIsLeft", "Tally", "Headcount", "Settle", "Unclaimed", "Agenda", "NeedsMe"]) {
      expect(prompt, name).toContain(`${name}(`);
    }
    expect(prompt).toContain("Never write a name, a count, a date or an amount yourself");
  });
});

describe("the built-in question matcher", () => {
  it("recognises common questions and points at real cards", () => {
    expect(replyFromText("Who hasn't answered?", group, now)).toEqual([{ view: "who_is_left", cardId: null }]);
    expect(replyFromText("who's left", group, now)).toEqual([{ view: "who_is_left", cardId: null }]);
    expect(replyFromText("What needs me?", group, now)).toEqual([{ view: "needs_me" }]);
    expect(replyFromText("what do I still need to do", group, now)).toEqual([{ view: "needs_me" }]);
    expect(replyFromText("who owes what?", group, now)).toEqual([{ view: "settle", cardId: null }]);
    expect(replyFromText("What's the plan?", group, now)[0]).toEqual({ view: "agenda", plan: null });

    const winning = replyFromText("what's winning?", group, now);
    expect(winning).toHaveLength(1);
    expect(winning[0].view).toBe("tally");
    const tallyCard = group.cards.find((c) => c.id === (winning[0] as { cardId: string }).cardId)!;
    expect(["poll", "when"]).toContain(tallyCard.kind);

    expect(replyFromText("who's coming?", group, now)).toEqual([{ view: "headcount", cardId: first("rsvp").id }]);

    // A plan name in the question picks that plan's card, and a poll is preferred to a when-works card.
    const dinner = replyFromText("what's winning for dinner?", group, now)[0] as { cardId: string };
    const dinnerCard = group.cards.find((c) => c.id === dinner.cardId)!;
    expect(dinnerCard.kind).toBe("poll");
    expect(`${dinnerCard.title} ${dinnerCard.plan ?? ""}`.toLowerCase()).toContain("dinner");
  });

  it("leaves planning sentences and answers alone", () => {
    for (const sentence of [
      "Plan dinner Saturday at 7, Thai or pizza",
      "Who's in for hiking Sunday?",
      "Poll: pizza or tacos tonight?",
      "I'm in for Saturday",
      "vote tacos",
      "I'll bring drinks",
      "",
    ]) {
      expect(replyFromText(sentence, group, now), sentence).toEqual([]);
    }
  });

  it("has nothing to say about an empty board", () => {
    const empty = { ...group, cards: [] };
    expect(replyFromText("Who hasn't answered?", empty, now)).toEqual([]);
    expect(replyFromText("who owes what?", empty, now)).toEqual([]);
    expect(replyFromText("what's winning?", empty, now)).toEqual([]);
  });

  it("lists split and when-works cards for the model, so a question can point at them", () => {
    const kinds = new Set(boardFor(group, now).map((c) => c.kind));
    for (const card of group.cards) {
      if (card.kind === "split") expect(kinds.has("split")).toBe(true);
    }
  });
});
