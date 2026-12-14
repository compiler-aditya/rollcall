import { describe, expect, it } from "vitest";
import { planToOpenUI, readPlan, unfence } from "../openui/codec";
import { rollcallSystemPrompt } from "../openui/spec";
import { planFromText } from "../planner/rules";
import type { Answer, Draft, PlanDraft } from "../planner/schema";

const everyKind: Draft[] = [
  { kind: "poll", title: "Thai or pizza?", options: ["Thai", "Pizza"], closesAt: "2026-12-18T18:00:00+05:30" },
  { kind: "when", title: "Which day works?", slots: ["Sat, Dec 19", "Sun, Dec 20"], closesAt: null },
  { kind: "wheel", title: "Who drives?", source: "members", names: [] },
  { kind: "wheel", title: "Which game?", source: "custom", names: ["Catan", "Uno"] },
  { kind: "rsvp", title: "Who's in for Saturday?" },
  { kind: "countdown", title: "Saturday dinner", at: "2026-12-19T19:00:00+05:30", label: "At Mei's" },
  { kind: "bring", title: "What to bring", items: ["Drinks", "Dessert"] },
  { kind: "todos", title: "Before we go", items: ["Book the cabin", "Check the tyres"] },
  { kind: "itinerary", title: "Saturday at the lake", stops: [{ time: "9:00", label: "Leave" }, { time: "Noon", label: "Lunch" }] },
  { kind: "split", title: "Trip costs", expenses: [{ label: "Gas", amount: 40, paidBy: "Mei" }, { label: "Snacks", amount: 12.5, paidBy: null }] },
  { kind: "chipin", title: "Gift for Mei", goal: 100 },
  { kind: "rides", title: "Rides to the lake" },
  { kind: "place", title: "Where we're meeting", address: "12 Lake Road", note: null },
  { kind: "link", title: "Cabin booking", url: "https://example.com/cabin", note: "Use my code" },
  { kind: "note", title: "Cabin rules", body: 'No shoes inside. "Quiet" after 10.' },
  { kind: "question", title: "Best thing you ate this month?" },
  { kind: "checkin", title: "7-day push-up challenge", days: 7 },
  { kind: "photos", title: "Photos from the trip", prompt: null },
];

describe("OpenUI Lang codec", () => {
  it("round-trips every kind of card through OpenUI Lang", () => {
    for (const draft of everyKind) {
      const plan: PlanDraft = { plan: null, cards: [draft] };
      const program = planToOpenUI(plan);
      const back = readPlan(program);
      expect(back.ok, program).toBe(true);
      expect(back.dropped, program).toBe(0);
      expect(back.plan.cards, program).toEqual([draft]);
    }
  });

  it("round-trips a whole plan with answers, layout line first", () => {
    const plan: PlanDraft = { plan: "Saturday dinner", cards: everyKind.slice(0, 6) };
    const answers: Answer[] = [
      { do: "vote", cardId: "c1", optionId: "o1" },
      { do: "rsvp", cardId: "c2", value: "in" },
      { do: "claim", cardId: "c3", itemId: "i2" },
      { do: "add_item", cardId: "c3", label: "Ice", claim: true },
      { do: "answer", cardId: "c4", text: "The ramen" },
      { do: "ack", cardId: "c5" },
      { do: "pledge", cardId: "c6", amount: 20 },
    ];
    const program = planToOpenUI(plan, answers);
    expect(program.split("\n")[0]).toMatch(/^root = Plan\("Saturday dinner", \[card1, /);
    const back = readPlan(program);
    expect(back.plan).toEqual(plan);
    expect(back.answers).toEqual(answers);
  });

  it("reads a half-received program: finished cards now, the rest pending", () => {
    const program = planToOpenUI({ plan: "Saturday dinner", cards: everyKind.slice(0, 4) });
    const lines = program.split("\n");

    const afterRoot = readPlan(lines[0]);
    expect(afterRoot.ok).toBe(true);
    expect(afterRoot.plan.cards).toEqual([]);
    expect(afterRoot.pending).toBe(4);

    const afterTwo = readPlan(lines.slice(0, 3).join("\n"));
    expect(afterTwo.plan.cards.map((c) => c.kind)).toEqual(["poll", "when"]);
    expect(afterTwo.pending).toBe(2);

    // Cut in the middle of a statement: nothing throws, and no half card is shown as finished.
    const cut = program.slice(0, program.indexOf("card2 =") + 20);
    expect(() => readPlan(cut)).not.toThrow();
    expect(readPlan(cut).plan.cards[0]).toEqual(everyKind[0]);

    expect(readPlan(program).pending).toBe(0);
  });

  it("drops a card that does not hold up and keeps the rest", () => {
    const program = [
      'root = Plan("Dinner", [a, b, c])',
      'a = Poll("Only one option?", ["Thai"], null)',
      'b = WhosIn("Who\'s in?")',
      'c = ChipIn("Gift", "lots")',
    ].join("\n");
    const back = readPlan(program);
    // The app's own rules decide later whether a one-option poll can be posted;
    // a chip-in with no number is not a card at all.
    expect(back.plan.cards.map((c) => c.kind)).toContain("rsvp");
    expect(back.plan.cards.some((c) => c.kind === "chipin")).toBe(false);
  });

  it("never invents ids: answers with no card id are left out", () => {
    const back = readPlan('root = Plan(null, [], [a])\na = Rsvp("", "in")');
    expect(back.answers).toEqual([]);
  });

  it("accepts an answer wrapped in a markdown fence, and rejects prose", () => {
    const program = planToOpenUI({ plan: null, cards: [everyKind[4]] });
    expect(readPlan("```openui-lang\n" + program + "\n```").plan.cards).toEqual([everyKind[4]]);
    expect(unfence("```\nroot = Plan(null, [])\n```")).toBe("root = Plan(null, [])");
    expect(readPlan("Sure! Here is your plan.").ok).toBe(false);
    expect(readPlan("").ok).toBe(false);
  });

  it("writes the rules planner's result as OpenUI Lang the same pipeline can read", () => {
    const now = Date.parse("2026-12-14T10:00:00Z");
    for (const sentence of [
      "Plan dinner Saturday at 7, Thai or pizza",
      "Poll: pizza or tacos tonight?",
      "Who's in for hiking Sunday?",
      "Carpool to the lake on Saturday",
    ]) {
      const plan = planFromText(sentence, { now, members: ["Mei", "Sam"] });
      const back = readPlan(planToOpenUI(plan));
      expect(back.plan, sentence).toEqual(plan);
    }
  });

  it("generates a system prompt that lists every card and answer", () => {
    const prompt = rollcallSystemPrompt();
    for (const name of [
      "Plan", "Poll", "When", "Wheel", "WhosIn", "Countdown", "BringList", "Todos", "Itinerary", "Stop",
      "SplitCosts", "Expense", "ChipIn", "Rides", "Place", "LinkCard", "Note", "Question", "CheckIn",
      "PhotoWall", "Vote", "Rsvp", "Claim", "AddItem", "Reply", "Ack", "Pledge",
    ]) {
      expect(prompt, name).toContain(`${name}(`);
    }
    expect(prompt).toContain("root = Plan(");
    expect(prompt).toContain("Rollcall");
  });
});
