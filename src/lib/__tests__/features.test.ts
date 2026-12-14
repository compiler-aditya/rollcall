import { describe, expect, it } from "vitest";
import { changesSince, demoYesterday, since } from "../catchup";
import { clientAction } from "../live/wire";
import { planToOpenUI, readPlan } from "../openui/codec";
import { importSystemPrompt, receiptSystemPrompt, rollcallSystemPrompt } from "../openui/spec";
import { answersToActions, boardFor, suggestionToAnswer } from "../planner/answers";
import { materialize, memberNamed, rideWords, suggestionsFor } from "../planner/materialize";
import { replyFromText } from "../planner/reply";
import type { PlanDraft } from "../planner/schema";
import { speakReply } from "../planner/speak";
import { reduce, type Action, type ActionBody } from "../reducer";
import { demoGroup } from "../seed";
import { apportion, billSummary, needsYou } from "../selectors";
import type { BillCard, Card, Group, MemberId } from "../types";

const now = new Date(2026, 11, 14, 16, 0).getTime();
let n = 0;
const newId = () => `x${n++}`;
const act = (group: Group, actor: MemberId, body: ActionBody) => reduce(group, { ...body, actor, at: now } as Action);
const card = <K extends Card["kind"]>(g: Group, id: string) => g.cards.find((c) => c.id === id) as Extract<Card, { kind: K }>;

function bill(over: Partial<BillCard> = {}): BillCard {
  return {
    id: "b1",
    kind: "bill",
    title: "Dinner at Thai Basil",
    createdBy: "you",
    createdAt: now,
    items: [
      { id: "i1", label: "2 × Pad thai", cents: 2800, by: ["you", "sam"] },
      { id: "i2", label: "Green curry", cents: 1450, by: ["priya"] },
      { id: "i3", label: "Spring rolls", cents: 800, by: [] },
    ],
    extraCents: 1008,
    ...over,
  };
}

describe("splitting a bill", () => {
  it("shares a total to the cent, so the parts always add up", () => {
    expect(apportion(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(apportion(1001, [3, 1])).toEqual([751, 250]);
    expect(apportion(0, [1, 2])).toEqual([0, 0]);
    expect(apportion(500, [0, 0])).toEqual([0, 0]);
    for (let total = 1; total < 300; total += 37) {
      const parts = apportion(total, [5, 3, 2, 7]);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
    }
  });

  it("splits shared items evenly and tax and tip in proportion to what each person had", () => {
    const sum = billSummary(bill());
    expect(sum.subtotalCents).toBe(5050);
    expect(sum.totalCents).toBe(6058);
    expect(sum.claimedCents).toBe(4250);
    expect(sum.unclaimedCents).toBe(800);
    const by = Object.fromEntries(sum.shares.map((s) => [s.member, s]));
    expect(by.you.itemsCents).toBe(1400);
    expect(by.sam.itemsCents).toBe(1400);
    expect(by.priya.itemsCents).toBe(1450);
    // Tax and tip follow only the claimed food, and add up exactly.
    const extra = sum.shares.reduce((a, s) => a + s.extraCents, 0);
    expect(extra).toBe(Math.round((1008 * 4250) / 5050));
    expect(sum.shares.reduce((a, s) => a + s.totalCents, 0)).toBe(4250 + extra);
    expect(sum.shares[0].member).toBe("priya");
  });

  it("asks you to tap what you had until you have claimed something", () => {
    expect(needsYou(bill(), "leo", now)).toBe(true);
    expect(needsYou(bill(), "you", now)).toBe(false);
    expect(needsYou(bill({ items: bill().items.map((i) => ({ ...i, by: ["sam"] })) }), "leo", now)).toBe(false);
  });

  it("toggles your claim and who paid, one tap at a time", () => {
    const g: Group = { ...demoGroup(now), cards: [bill()] };
    const leo = act(g, "leo", { type: "bill.toggle", cardId: "b1", itemId: "i1" });
    expect(card<"bill">(leo, "b1").items[0].by).toEqual(["you", "sam", "leo"]);
    const back = act(leo, "leo", { type: "bill.toggle", cardId: "b1", itemId: "i1" });
    expect(card<"bill">(back, "b1").items[0].by).toEqual(["you", "sam"]);
    const paid = act(g, "priya", { type: "bill.paid", cardId: "b1" });
    expect(card<"bill">(paid, "b1").paidBy).toBe("priya");
    expect(card<"bill">(act(paid, "priya", { type: "bill.paid", cardId: "b1" }), "b1").paidBy).toBeUndefined();
  });

  it("is a card a shared group accepts only when nobody is on any item yet", () => {
    const fresh = { ...bill(), items: bill().items.map((i) => ({ ...i, by: [] })) };
    expect(clientAction.safeParse({ type: "cards.post", cards: [fresh] }).success).toBe(true);
    expect(clientAction.safeParse({ type: "cards.post", cards: [bill()] }).success).toBe(false);
    expect(clientAction.safeParse({ type: "bill.toggle", cardId: "b1", itemId: "i1" }).success).toBe(true);
    expect(clientAction.safeParse({ type: "bill.paid", cardId: "b1" }).success).toBe(true);
  });

  it("comes from a draft with the payer matched to a real member", () => {
    const g = demoGroup(now);
    const plan: PlanDraft = {
      plan: null,
      cards: [
        {
          kind: "bill",
          title: "Dinner at Thai Basil",
          items: [
            { label: "Pad thai", amount: 14 },
            { label: "", amount: 3 },
            { label: "Curry", amount: Number.NaN },
          ],
          extra: 4.48,
          paidBy: "priya",
          place: "Thai Basil",
        },
      ],
    };
    const [made] = materialize(plan, { group: g, actor: "you", now, newId });
    expect(made).toMatchObject({ kind: "bill", paidBy: "priya", extraCents: 448, place: "Thai Basil" });
    expect((made as BillCard).items).toEqual([{ id: expect.any(String), label: "Pad thai", cents: 1400, by: [] }]);
  });

  it("answers by voice: had this, paid the bill", () => {
    const g: Group = { ...demoGroup(now), cards: [bill()] };
    const done = answersToActions(g, "leo", [{ do: "had", cardId: "b1", itemId: "i3" }, { do: "paid_bill", cardId: "b1" }], newId, now);
    expect(done.actions).toEqual([
      { type: "bill.toggle", cardId: "b1", itemId: "i3" },
      { type: "bill.paid", cardId: "b1" },
    ]);
    const board = boardFor(g, now, "you");
    expect(board[0].options?.map((o) => o.label)).toEqual(["2 × Pad thai, $28", "Green curry, $14.50", "Spring rolls, $8"]);
    expect(board[0].options?.[0]).toMatchObject({ taken: true, mine: true });
  });
});

describe("suggestions from a pasted chat", () => {
  const g = demoGroup(now);
  const when = card<"when">(g, "c-when");

  it("matches names to real members, and 'me' to whoever is posting", () => {
    expect(memberNamed(g.members, "jordan")?.id).toBe("jordan");
    expect(memberNamed(g.members, "Priya Shah")?.id).toBe("priya");
    expect(memberNamed(g.members, "me", "you")?.id).toBe("you");
    expect(memberNamed(g.members, "Alex")).toBeUndefined();
  });

  it("keeps only what a known member said that this card can take", () => {
    const out = suggestionsFor(
      when,
      [
        { who: "Jordan", answer: "dec 19–20", quote: "19th works for me" },
        { who: "Alex", answer: "Dec 19–20", quote: "me too" },
        { who: "Mei", answer: "Dec 12", quote: "12th?" },
        { who: "Sam", answer: "Dec 26–27", quote: "26th" },
        { who: "Sam", answer: "Jan 2–3", quote: "or jan" },
      ],
      g.members,
      "you",
    );
    expect(out).toEqual([
      { who: "jordan", answer: "Dec 19–20", quote: "19th works for me" },
      { who: "sam", answer: "Dec 26–27", quote: "26th" },
      { who: "sam", answer: "Jan 2–3", quote: "or jan" },
    ]);
  });

  it("reads rsvp words and ride words", () => {
    const rsvp = card(g, "c-rsvp");
    expect(suggestionsFor(rsvp, [{ who: "Leo", answer: "yes", quote: "I'm in" }], g.members, "you")).toEqual([{ who: "leo", answer: "in", quote: "I'm in" }]);
    expect(rideWords("drive 2")).toEqual({ drive: 2 });
    expect(rideWords("I can drive")).toEqual({ drive: 3 });
    expect(rideWords("ride with Sam")).toEqual({ with: "sam" });
    expect(rideWords("pizza")).toBeNull();
  });

  it("become fromChat on the cards a chat makes, never answers", () => {
    const plan: PlanDraft = {
      plan: "Lake trip",
      cards: [
        { kind: "when", title: "Which weekend?", slots: ["Sat 19 Dec", "Sat 26 Dec"], closesAt: null, said: [{ who: "Jordan", answer: "Sat 19 Dec", quote: "19th works for me" }] },
        { kind: "rides", title: "Rides", said: [{ who: "Sam", answer: "drive 3", quote: "I can drive, 3 seats" }] },
        { kind: "poll", title: "Where?", options: ["Lake", "Beach"], closesAt: null },
      ],
    };
    const cards = materialize(plan, { group: g, actor: "you", now, newId });
    expect(cards[0]).toMatchObject({ kind: "when", picks: {}, fromChat: [{ who: "jordan", answer: "Sat 19 Dec", quote: "19th works for me" }] });
    expect(cards[1]).toMatchObject({ kind: "rides", rides: [], fromChat: [{ who: "sam", answer: "drive 3" }] });
    expect(cards[2].fromChat).toBeUndefined();
  });

  it("turn into the right answer when the person confirms", () => {
    const poll = card<"poll">(g, "c-poll");
    expect(suggestionToAnswer(poll, { who: "mei", answer: "sushi ko", quote: "sushi pls" }, g)).toEqual({ do: "vote", cardId: "c-poll", optionId: "o3" });
    expect(suggestionToAnswer(when, { who: "mei", answer: "Dec 26–27", quote: "26th" }, g)).toEqual({ do: "pick_slots", cardId: "c-when", slotIds: ["w2"] });
    const rides = card<"rides">(g, "c-rides");
    expect(suggestionToAnswer(rides, { who: "leo", answer: "ride with Jordan", quote: "jordan can I ride with u" }, g)).toEqual({ do: "join_ride", cardId: "c-rides", rideId: "r2" });
    expect(suggestionToAnswer(rides, { who: "mei", answer: "drive 2", quote: "I'll drive" }, g)).toEqual({ do: "offer_ride", cardId: "c-rides", seats: 2, from: null });
    const bring = card<"bring">(g, "c-bring");
    expect(suggestionToAnswer(bring, { who: "leo", answer: "Ice", quote: "I'll get ice" }, g)).toEqual({ do: "add_item", cardId: "c-bring", label: "Ice", claim: true });
    expect(suggestionToAnswer(poll, { who: "mei", answer: "Tacos", quote: "tacos" }, g)).toBeNull();
  });

  it("go away when that person answers, or says it's not what they meant", () => {
    const base: Group = { ...g, cards: g.cards.map((c) => (c.id === "c-poll" ? { ...c, fromChat: [{ who: "mei", answer: "Sushi Ko", quote: "sushi" }, { who: "leo", answer: "Thai Basil", quote: "thai" }] } : c)) };
    const voted = act(base, "mei", { type: "poll.vote", cardId: "c-poll", optionId: "o1" });
    expect(card(voted, "c-poll").fromChat).toEqual([{ who: "leo", answer: "Thai Basil", quote: "thai" }]);
    const dismissed = act(voted, "leo", { type: "card.unsuggest", cardId: "c-poll" });
    expect(card(dismissed, "c-poll").fromChat).toBeUndefined();
    // Someone else's answer leaves your suggestion alone.
    expect(card(act(base, "sam", { type: "poll.vote", cardId: "c-poll", optionId: "o2" }), "c-poll").fromChat).toHaveLength(2);
  });

  it("ride along on posted cards in a shared group", () => {
    const posted = { ...card(g, "c-question"), answers: {}, fromChat: [{ who: "mei", answer: "Ramen", quote: "the ramen at Ippudo" }] };
    expect(clientAction.safeParse({ type: "cards.post", cards: [posted] }).success).toBe(true);
    expect(clientAction.safeParse({ type: "card.unsuggest", cardId: "c-question" }).success).toBe(true);
  });
});

describe("OpenUI Lang for the new pieces", () => {
  it("round-trips a bill and cards with chat suggestions", () => {
    const plan: PlanDraft = {
      plan: "Lake trip",
      cards: [
        { kind: "when", title: "Which weekend?", slots: ["Sat 19 Dec", "Sat 26 Dec"], closesAt: null, said: [{ who: "Jordan", answer: "Sat 19 Dec", quote: "19th \"works\" for me" }] },
        { kind: "rsvp", title: "Who's in?", said: [{ who: "Mei", answer: "in", quote: "me!!" }] },
        { kind: "bill", title: "Dinner", items: [{ label: "2 × Pad thai", amount: 28 }, { label: "Lassi", amount: 5.5 }], extra: 10.08, paidBy: "Priya", place: "Thai Basil" },
      ],
    };
    const back = readPlan(planToOpenUI(plan));
    expect(back.dropped).toBe(0);
    expect(back.plan).toEqual(plan);
  });

  it("reads the bill commands and the catch-up view", () => {
    const read = readPlan('root = Plan(null, [], [a, b], [c])\na = HadItem("b1", "i2")\nb = PaidBill("b1")\nc = CatchUp()');
    expect(read.answers).toEqual([{ do: "had", cardId: "b1", itemId: "i2" }, { do: "paid_bill", cardId: "b1" }]);
    expect(read.reply).toEqual([{ view: "catch_up" }]);
  });

  it("drops a Said that is missing who said it, keeps the card", () => {
    const read = readPlan('root = Plan("x", [w])\nw = WhosIn("Who\'s in?", [Said("", "in", "yes"), Said("Leo", "maybe", "maybe")])');
    expect(read.plan.cards[0]).toEqual({ kind: "rsvp", title: "Who's in?", said: [{ who: "Leo", answer: "maybe", quote: "maybe" }] });
  });

  it("tells each model about the new components, with examples", () => {
    expect(rollcallSystemPrompt()).toContain("Bill(");
    expect(rollcallSystemPrompt()).toContain("CatchUp(");
    expect(importSystemPrompt()).toContain('Said("Jordan", "Sat 19 Dec", "19th works for me")');
    expect(importSystemPrompt()).toContain("Never guess");
    expect(receiptSystemPrompt()).toContain('BillLine("2 × Pad thai", 28)');
  });
});

describe("catching up", () => {
  const g = demoGroup(now);

  it("lists what other people did since a snapshot, never what you did", () => {
    const changes = changesSince(demoYesterday(g), g, "you");
    const lines = changes.map((c) => `${c.who ?? ""}: ${c.text}`);
    expect(lines).toEqual(
      expect.arrayContaining([
        "jordan: posted Rides to the lake",
        "jordan: voted Thai Basil on Where should we eat",
        "priya: picked Dec 26–27 on Which weekend works for the lake",
        "mei: is in for Saturday dinner",
        "leo: is a maybe for Saturday dinner",
        "jordan: is bringing Speaker",
        "priya: paid $240 for the cabin",
      ]),
    );
    const mine = act(g, "you", { type: "poll.vote", cardId: "c-poll", optionId: "o2" });
    expect(changesSince(g, mine, "you")).toEqual([]);
    expect(changesSince(g, mine, "sam").map((c) => c.text)).toEqual(["voted Tony's Pizza on Where should we eat"]);
  });

  it("notices bills: what people had and who paid", () => {
    const before: Group = { ...g, cards: [bill({ items: bill().items.map((i) => ({ ...i, by: [] })) })] };
    let after = act(before, "mei", { type: "bill.toggle", cardId: "b1", itemId: "i2" });
    after = act(after, "sam", { type: "bill.paid", cardId: "b1" });
    expect(changesSince(before, after, "you").map((c) => `${c.who}: ${c.text}`)).toEqual([
      "mei: had Green curry on Dinner at Thai Basil",
      "sam: paid Dinner at Thai Basil",
    ]);
  });

  it("is asked for in words, and read out loud", () => {
    expect(replyFromText("what did I miss?", g, now)).toEqual([{ view: "catch_up" }]);
    expect(replyFromText("catch me up", g, now)).toEqual([{ view: "catch_up" }]);
    expect(replyFromText("what am I missing", g, now)).toEqual([{ view: "needs_me" }]);
    const spoken = speakReply([{ view: "catch_up" }], g, "you", now, demoYesterday(g));
    expect(spoken).toMatch(/^Since you last looked: Jordan posted Rides to the lake, Priya picked Dec 26–27/);
    expect(changesSince(demoYesterday(g), g, "you")[0]).toMatchObject({ who: "jordan", text: "posted Rides to the lake", cardId: "c-rides" });
    expect(speakReply([{ view: "catch_up" }], g, "you", now, g)).toBe("Nothing new since you last looked.");
    expect(since(now - 3 * 3600_000, now)).toBe("3 hours ago");
    expect(since(now - 26 * 3600_000, now)).toBe("yesterday");
  });
});

describe("reading a bill's numbers", () => {
  it("works out tax and tip from the printed total instead of trusting the model's sum", () => {
    const read = readPlan(
      'root = Plan(null, [bill])\nbill = Bill("Dinner", [a, b], 325.94, null, "The Bombay Canteen", 2333)\na = BillLine("Butter Chicken", 420)\nb = BillLine("Rest of the food", 1600)',
    );
    expect(read.plan.cards[0]).toMatchObject({ kind: "bill", extra: 313, place: "The Bombay Canteen" });
  });

  it("falls back to the model's extra when no total was printed, or the total is below the items", () => {
    const none = readPlan('root = Plan(null, [bill])\nbill = Bill("Lunch", [a], 1.5, null, null)\na = BillLine("Soup", 8)');
    expect(none.plan.cards[0]).toMatchObject({ extra: 1.5 });
    const low = readPlan('root = Plan(null, [bill])\nbill = Bill("Lunch", [a], 1.5, null, null, 6)\na = BillLine("Soup", 8)');
    expect(low.plan.cards[0]).toMatchObject({ extra: 1.5 });
  });
});

/** What Nebius (DeepSeek-V4.1-Flash) wrote for a real, messy pasted chat, Dec 15 2026. */
const GOA_CHAT_ANSWER = "root = Plan(\"Goa trip\", [weekend, stay, costs, rides, bring, todos])\nweekend = When(\"Which weekend works for Goa?\", [\"Sat 9 Jan\", \"Sat 16 Jan\"], null, [w1, w2])\nw1 = Said(\"Jordan\", \"Sat 16 Jan\", \"16th works for me, 9th I have a wedding\")\nw2 = Said(\"Leo\", \"Sat 9 Jan\", \"9th pls, 16th is my sister's thing\")\nstay = Poll(\"Where do we stay?\", [\"Villa in Assagao\", \"Hostel in Anjuna\"], null, [p1, p2, p3])\np1 = Said(\"Sam\", \"Villa in Assagao\", \"villa obv\")\np2 = Said(\"Mei\", \"Villa in Assagao\", \"villa!!\")\np3 = Said(\"Jordan\", \"Villa in Assagao\", \"hostel is cheaper but ok villa\")\ncosts = SplitCosts(\"Goa trip costs\", [e1])\ne1 = Expense(\"Villa deposit\", 5000, \"Priya\")\nrides = Rides(\"Rides to the airport\", [r1, r2])\nr1 = Said(\"Sam\", \"drive 3\", \"I can drive, 3 seats\")\nr2 = Said(\"Leo\", \"ride with Sam\", \"I'll ride with Sam\")\nbring = BringList(\"What to bring\", [\"Speaker\", \"Sunscreen and snacks\"], [b1, b2])\nb1 = Said(\"Mei\", \"Speaker\", \"I'll bring the speaker\")\nb2 = Said(\"Jordan\", \"Sunscreen and snacks\", \"I'll handle sunscreen and snacks\")\ntodos = Todos(\"Trip to-dos\", [\"Book flights\"])";

describe("a real answer from Nebius for a pasted chat", () => {
  const g = demoGroup(now);
  const read = readPlan(GOA_CHAT_ANSWER);
  const cards = materialize(read.plan, { group: g, actor: "you", now, newId });

  it("becomes six cards with nothing dropped", () => {
    expect(read.dropped).toBe(0);
    expect(cards.map((c) => c.kind)).toEqual(["when", "poll", "split", "rides", "bring", "todos"]);
    expect(cards.every((c) => c.plan === "Goa trip")).toBe(true);
  });

  it("keeps every suggestion as a suggestion, attributed to the right member", () => {
    const all = cards.flatMap((c) => (c.fromChat ?? []).map((s) => `${c.kind}:${s.who}:${s.answer}`));
    expect(all).toEqual([
      "when:jordan:Sat 16 Jan",
      "when:leo:Sat 9 Jan",
      "poll:sam:Villa in Assagao",
      "poll:mei:Villa in Assagao",
      "poll:jordan:Villa in Assagao",
      "rides:sam:drive 3",
      "rides:leo:ride with Sam",
      "bring:mei:Speaker",
      "bring:jordan:Sunscreen and snacks",
    ]);
    // Nobody's answer counts yet.
    expect(cards[0]).toMatchObject({ picks: {} });
    expect(cards[1]).toMatchObject({ votes: {} });
    expect(cards[3]).toMatchObject({ rides: [] });
    // Money that was already paid is a fact, attributed to the payer.
    expect(cards[2]).toMatchObject({ expenses: [{ by: "priya", label: "Villa deposit", cents: 500000 }] });
    // "Someone needs to book flights" is a task, not a volunteer.
    expect(cards[5]).toMatchObject({ items: [{ label: "Book flights" }] });
    expect(cards[5].fromChat).toBeUndefined();
  });

  it("confirms into real answers, in order: Sam's car first, then Leo's seat in it", () => {
    let group: Group = { ...g, cards: [...cards, ...g.cards] };
    const confirm = (who: MemberId, kind: Card["kind"]) => {
      const card = group.cards.find((c) => c.kind === kind && c.plan === "Goa trip")!;
      const s = card.fromChat!.find((x) => x.who === who)!;
      const answer = suggestionToAnswer(card, s, group)!;
      const done = answersToActions(group, who, [answer], newId, now);
      group = done.actions.reduce((acc, body) => act(acc, who, body), group);
    };
    const rides = () => group.cards.find((c) => c.kind === "rides" && c.plan === "Goa trip") as Extract<Card, { kind: "rides" }>;
    // Leo can't take a seat in a car Sam hasn't confirmed yet.
    expect(suggestionToAnswer(rides(), rides().fromChat!.find((s) => s.who === "leo")!, group)).toBeNull();
    confirm("sam", "rides");
    expect(rides().rides).toEqual([{ id: expect.any(String), driver: "sam", seats: 3, riders: [] }]);
    confirm("leo", "rides");
    expect(rides().rides[0].riders).toEqual(["leo"]);
    // Each confirmation cleared only that person's suggestion.
    expect(rides().fromChat).toBeUndefined();
    confirm("mei", "poll");
    const poll = group.cards.find((c) => c.kind === "poll" && c.plan === "Goa trip") as Extract<Card, { kind: "poll" }>;
    expect(Object.keys(poll.votes)).toEqual(["mei"]);
    expect(poll.fromChat!.map((s) => s.who)).toEqual(["sam", "jordan"]);
  });
});

describe("who owes what, out loud, with a bill on the board", () => {
  it("reads the demo's pizza bill: what each person owes the one who paid", () => {
    const g = demoGroup(now);
    const spoken = speakReply([{ view: "settle", cardId: "c-bill" }], g, "you", now);
    expect(spoken).toMatch(/^Friday pizza night: /);
    expect(spoken).toMatch(/Jordan owes Sam \$\d+\.\d\d/);
    expect(spoken).toMatch(/Priya owes Sam \$\d+\.\d\d/);
    expect(spoken).toMatch(/Mei owes Sam \$\d+\.\d\d/);
    expect(spoken).not.toMatch(/Sam owes Sam/);
  });
});

describe("costs from a chat, paid by someone not in the group", () => {
  it("are left out rather than put on whoever posts", () => {
    const g = demoGroup(now);
    const [made] = materialize(
      { plan: null, cards: [{ kind: "split", title: "Trip costs", expenses: [
        { label: "Villa deposit", amount: 5000, paidBy: "Riya" },
        { label: "Gas", amount: 40, paidBy: "Sam" },
        { label: "Snacks", amount: 12, paidBy: null },
      ] }] },
      { group: g, actor: "you", now, newId },
    );
    expect((made as Extract<Card, { kind: "split" }>).expenses.map((e) => `${e.by}:${e.label}`)).toEqual(["sam:Gas", "you:Snacks"]);
  });
});
