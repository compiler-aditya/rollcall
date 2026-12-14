import { describe, expect, it } from "vitest";
import { planToOpenUI, readPlan } from "../openui/codec";
import { rollcallSystemPrompt } from "../openui/spec";
import { answersFromText, answersToActions, boardFor } from "../planner/answers";
import type { Answer } from "../planner/schema";
import { speakReply } from "../planner/speak";
import { reduce, type Action, type ActionBody } from "../reducer";
import { demoGroup } from "../seed";
import type { Card, Group } from "../types";
import { sentenceFrom, speechChunks, STOP_WORDS, voiceProblem } from "../voice";

const now = new Date(2026, 11, 14, 16, 0).getTime();
const me = "you";
let n = 0;
const newId = () => `new${n++}`;

/** Apply what a sentence's commands do, exactly as the composer does. */
function run(group: Group, answers: Answer[]) {
  const done = answersToActions(group, me, answers, newId, now);
  const next = done.actions.reduce((g, body: ActionBody) => reduce(g, { ...body, actor: me, at: now } as Action), group);
  return { next, done };
}
const card = <K extends Card["kind"]>(g: Group, id: string) => g.cards.find((c) => c.id === id) as Extract<Card, { kind: K }>;

describe("every tap on the board has a voice command", () => {
  const g = demoGroup(now);

  it("picks times, or none", () => {
    const { next, done } = run(g, [{ do: "pick_slots", cardId: "c-when", slotIds: ["w1", "w3"] }]);
    expect(card<"when">(next, "c-when").picks[me]).toEqual(expect.arrayContaining(["w1", "w3"]));
    expect(done.said[0]).toContain("Dec 19–20");
    const none = run(next, [{ do: "no_slots", cardId: "c-when" }]).next;
    expect(card<"when">(none, "c-when").picks[me]).toEqual([]);
  });

  it("does not untick a time that already works when it is said again", () => {
    const once = run(g, [{ do: "pick_slots", cardId: "c-when", slotIds: ["w1"] }]).next;
    const twice = run(once, [{ do: "pick_slots", cardId: "c-when", slotIds: ["w1"] }]).next;
    expect(card<"when">(twice, "c-when").picks[me]).toContain("w1");
  });

  it("spins the wheel to one of its names", () => {
    const { next, done } = run(g, [{ do: "spin", cardId: "c-wheel" }]);
    const wheel = card<"wheel">(next, "c-wheel");
    expect(wheel.names).toContain(wheel.result);
    expect(done.said[0]).toBe(`The wheel picked ${wheel.result}`);
    expect(run(next, [{ do: "spin", cardId: "c-wheel" }]).done.actions).toEqual([]);
  });

  it("ticks a to-do off and on, and gives back what you took", () => {
    const ticked = run(g, [{ do: "tick", cardId: "c-todos", itemId: "t4", done: true }]).next;
    expect(card<"todos">(ticked, "c-todos").items.find((i) => i.id === "t4")).toMatchObject({ done: true, by: me });
    const reopened = run(ticked, [{ do: "tick", cardId: "c-todos", itemId: "t4", done: false }]).next;
    expect(card<"todos">(reopened, "c-todos").items.find((i) => i.id === "t4")?.done).toBe(false);

    const claimed = run(g, [{ do: "claim", cardId: "c-bring", itemId: "b1" }]).next;
    const released = run(claimed, [{ do: "release", cardId: "c-bring", itemId: "b1" }]).next;
    expect(card<"bring">(released, "c-bring").items.find((i) => i.id === "b1")?.by).toBeUndefined();
    // Someone else's item can't be given back for them.
    expect(run(g, [{ do: "release", cardId: "c-bring", itemId: "b2" }]).done.actions).toEqual([]);
  });

  it("adds an expense paid by the speaker", () => {
    const { next } = run(g, [{ do: "expense", cardId: "c-split", label: "Gas", amount: 40 }]);
    const split = card<"split">(next, "c-split");
    expect(split.expenses.at(-1)).toMatchObject({ by: me, label: "Gas", cents: 4000 });
  });

  it("checks in for today, once", () => {
    const { next, done } = run(g, [{ do: "checkin", cardId: "c-checkin" }]);
    expect(card<"checkin">(next, "c-checkin").checks[me]).toContain("2026-12-14");
    expect(done.said[0]).toContain("Checked in");
    expect(run(next, [{ do: "checkin", cardId: "c-checkin" }]).done.said[0]).toBe("You already checked in today");
  });

  it("offers a ride, takes a seat and leaves it", () => {
    const offered = run(g, [{ do: "offer_ride", cardId: "c-rides", seats: 2, from: "Mei's" }]).next;
    expect(card<"rides">(offered, "c-rides").rides.find((r) => r.driver === me)).toMatchObject({ seats: 2, from: "Mei's" });
    const left = run(offered, [{ do: "leave_ride", cardId: "c-rides" }]).next;
    expect(card<"rides">(left, "c-rides").rides.some((r) => r.driver === me)).toBe(false);

    const joined = run(g, [{ do: "join_ride", cardId: "c-rides", rideId: "r2" }]);
    expect(card<"rides">(joined.next, "c-rides").rides.find((r) => r.id === "r2")?.riders).toContain(me);
    expect(joined.done.said[0]).toBe("You're riding with Jordan");
    const gaveUp = run(joined.next, [{ do: "leave_ride", cardId: "c-rides" }]).next;
    expect(card<"rides">(gaveUp, "c-rides").rides.find((r) => r.id === "r2")?.riders).not.toContain(me);
  });

  it("closes voting, pins, recolours, renames, adds an option and moves a card", () => {
    const { next } = run(g, [
      { do: "close", cardId: "c-poll" },
      { do: "pin", cardId: "c-question", pinned: true },
      { do: "recolor", cardId: "c-countdown", color: "pink" },
      { do: "rename", cardId: "c-place", title: "The cabin" },
      { do: "add_option", cardId: "c-when", label: "Jan 9–10" },
      { do: "move", cardId: "c-link", to: "top" },
    ]);
    expect(card<"poll">(next, "c-poll").closedAt).toBe(now);
    expect(card(next, "c-question").pinned).toBe(true);
    expect(card(next, "c-countdown").color).toBe("rose");
    expect(card(next, "c-place").title).toBe("The cabin");
    expect(card<"when">(next, "c-when").slots.map((s) => s.label)).toContain("Jan 9–10");
    expect(next.cards[0].id).toBe("c-link");
  });

  it("works on closed cards for pin and remove, and removing offers the card back", () => {
    const { next, done } = run(g, [{ do: "remove", cardId: "c-movie" }]);
    expect(next.cards.some((c) => c.id === "c-movie")).toBe(false);
    expect(done.effects).toEqual([{ type: "removed", card: card(g, "c-movie"), beforeId: null }]);
  });

  it("opens views, cards and the share sheet without changing the group", () => {
    const { next, done } = run(g, [
      { do: "view", view: "plan" },
      { do: "focus", cardId: "c-note" },
      { do: "share", cardId: "c-poll" },
    ]);
    expect(next).toBe(g);
    expect(done.effects).toEqual([
      { type: "view", view: "plan" },
      { type: "focus", cardId: "c-note" },
      { type: "share", cardId: "c-poll" },
    ]);
  });

  it("changes group settings: currency, name, look and UPI", () => {
    const { next } = run(g, [
      { do: "currency", code: "inr" },
      { do: "rename_group", name: "Lake crew" },
      { do: "look", bg: "blue", pattern: "grid", cards: null },
      { do: "upi", upi: "you@okbank" },
    ]);
    expect(next.currency).toBe("INR");
    expect(next.name).toBe("Lake crew");
    expect(next.look).toMatchObject({ bg: "sky", pattern: "grid" });
    expect(next.members.find((m) => m.id === me)?.upi).toBe("you@okbank");
  });

  it("ignores commands that don't fit the board: wrong ids, wrong kinds, bad values", () => {
    const { next, done } = run(g, [
      { do: "spin", cardId: "c-poll" },
      { do: "checkin", cardId: "nope" },
      { do: "recolor", cardId: "c-poll", color: "chartreuse" },
      { do: "close", cardId: "c-movie" },
      { do: "currency", code: "XYZ" },
      { do: "upi", upi: "not an id" },
      { do: "offer_ride", cardId: "c-rides", seats: 40, from: null },
    ]);
    expect(next).toBe(g);
    expect(done.actions).toEqual([]);
  });
});

describe("the commands in OpenUI Lang", () => {
  const all: Answer[] = [
    { do: "pick_slots", cardId: "c1", slotIds: ["s1", "s2"] },
    { do: "no_slots", cardId: "c1" },
    { do: "spin", cardId: "c2" },
    { do: "tick", cardId: "c3", itemId: "i1", done: true },
    { do: "tick", cardId: "c3", itemId: "i1", done: false },
    { do: "release", cardId: "c3", itemId: "i2" },
    { do: "expense", cardId: "c4", label: "Gas", amount: 40.5 },
    { do: "checkin", cardId: "c5" },
    { do: "offer_ride", cardId: "c6", seats: 3, from: "Mei's" },
    { do: "offer_ride", cardId: "c6", seats: 2, from: null },
    { do: "join_ride", cardId: "c6", rideId: "r1" },
    { do: "leave_ride", cardId: "c6" },
    { do: "close", cardId: "c7" },
    { do: "pin", cardId: "c8", pinned: true },
    { do: "pin", cardId: "c8", pinned: false },
    { do: "remove", cardId: "c9" },
    { do: "recolor", cardId: "c9", color: "mint" },
    { do: "rename", cardId: "c9", title: 'The "big" one' },
    { do: "add_option", cardId: "c7", label: "Sushi" },
    { do: "move", cardId: "c9", to: "bottom" },
    { do: "focus", cardId: "c9" },
    { do: "share", cardId: "c9" },
    { do: "view", view: "list" },
    { do: "currency", code: "EUR" },
    { do: "rename_group", name: "Lake crew" },
    { do: "look", bg: "sky", pattern: null, cards: "plain" },
    { do: "upi", upi: "me@bank" },
  ];

  it("round-trips every command", () => {
    for (let i = 0; i < all.length; i += 10) {
      const chunk = all.slice(i, i + 10);
      const program = planToOpenUI({ plan: null, cards: [] }, chunk);
      const back = readPlan(program);
      expect(back.dropped, program).toBe(0);
      expect(back.answers, program).toEqual(chunk);
    }
  });

  it("tells the model about every command, with an example", () => {
    const prompt = rollcallSystemPrompt();
    for (const name of [
      "PickSlots", "NoSlots", "Spin", "Tick", "Release", "AddExpense", "MarkCheckIn", "OfferRide", "JoinRide",
      "LeaveRide", "CloseCard", "Pin", "RemoveCard", "Recolor", "Rename", "AddOption", "MoveCard", "FocusCard",
      "ShareCard", "ShowView", "SetCurrency", "RenameGroup", "SetLook", "SetUpi",
    ]) {
      expect(prompt, name).toContain(`${name}(`);
    }
    expect(prompt).toContain('MarkCheckIn("c4")');
  });
});

describe("what the model is told about the board", () => {
  const g = demoGroup(now);
  const board = boardFor(g, now, me);

  it("lists every card, open ones first, and marks closed and pinned ones", () => {
    expect(board).toHaveLength(g.cards.length);
    expect(board.at(-1)).toMatchObject({ id: "c-movie", closed: true });
    expect(board.find((c) => c.id === "c-note")?.pinned).toBe(true);
  });

  it("gives the parts commands point at, and which are the speaker's own", () => {
    expect(board.find((c) => c.id === "c-when")?.options?.map((o) => o.id)).toEqual(["w1", "w2", "w3"]);
    expect(board.find((c) => c.id === "c-todos")?.options?.find((o) => o.id === "t1")).toMatchObject({ done: true, taken: true });
    expect(board.find((c) => c.id === "c-rides")?.options?.[0].label).toMatch(/^Sam's car, 2 of 3 seats free/);
    const joined = run(g, [{ do: "join_ride", cardId: "c-rides", rideId: "r2" }]).next;
    expect(boardFor(joined, now, me).find((c) => c.id === "c-rides")?.options?.find((o) => o.id === "r2")?.mine).toBe(true);
  });

  it("never includes anyone's answers or amounts", () => {
    expect(JSON.stringify(board)).not.toMatch(/votes|responses|pledges|seenBy|picks|expenses|cents|riders|checks/);
  });
});

describe("the built-in fallback understands common spoken commands", () => {
  const g = demoGroup(now);
  const say = (text: string) => answersFromText(text, g, now);

  it.each([
    ["show the list", { do: "view", view: "list" }],
    ["switch to plan view", { do: "view", view: "plan" }],
    ["check me in", { do: "checkin", cardId: "c-checkin" }],
    ["I did my push-ups", { do: "checkin", cardId: "c-checkin" }],
    ["spin the wheel", { do: "spin", cardId: "c-wheel" }],
    ["I paid 40 for gas", { do: "expense", cardId: "c-split", label: "Gas", amount: 40 }],
    ["I can drive, three seats", { do: "offer_ride", cardId: "c-rides", seats: 3, from: null }],
    ["I'll ride with Jordan", { do: "join_ride", cardId: "c-rides", rideId: "r2" }],
    ["I need a ride", { do: "join_ride", cardId: "c-rides", rideId: "r1" }],
    ["mark buy firewood done", { do: "tick", cardId: "c-todos", itemId: "t4", done: true }],
    ["I made a playlist", { do: "tick", cardId: "c-todos", itemId: "t3", done: true }],
    ["close the poll", { do: "close", cardId: "c-poll" }],
    ["pin the cabin rules", { do: "pin", cardId: "c-note", pinned: true }],
    ["unpin cabin rules", { do: "pin", cardId: "c-note", pinned: false }],
    ["delete the movie night card", { do: "remove", cardId: "c-movie" }],
    ["open the road trip playlist", { do: "focus", cardId: "c-link" }],
    ["share the dinner poll", { do: "share", cardId: "c-poll" }],
  ])("%s", (text, expected) => {
    expect(say(text)).toEqual([expected]);
  });

  it("still answers the old way", () => {
    expect(say("I'm in")).toEqual([{ do: "rsvp", cardId: "c-rsvp", value: "in" }]);
    expect(say("vote sushi")).toEqual([{ do: "vote", cardId: "c-poll", optionId: "o3" }]);
  });

  it("leaves planning sentences alone", () => {
    for (const text of ["Plan dinner Saturday at 7, Thai or pizza", "Poll: pizza or tacos tonight?", "Carpool to the lake on Saturday"]) {
      expect(say(text), text).toEqual([]);
    }
  });
});

describe("spoken answers to questions", () => {
  const g = demoGroup(now);

  it("reads names and numbers from the board, not from the model", () => {
    const text = speakReply(
      [
        { view: "say", text: "Here you go." },
        { view: "tally", cardId: "c-poll" },
        { view: "needs_me" },
      ],
      g,
      me,
      now,
    );
    expect(text).toMatch(/^Here you go\. For Where should we eat, Thai Basil leads with 2 votes, then Tony's Pizza with 1\./);
    expect(text).not.toMatch(/\?[.,]/);
    expect(text).toMatch(/cards? needs? you: /);
  });

  it("says who pays whom, and who still has to answer", () => {
    expect(speakReply([{ view: "settle", cardId: "c-split" }], g, me, now)).toMatch(/^Lake trip costs: .+ pays? .+\$/);
    expect(speakReply([{ view: "who_is_left", cardId: "c-rsvp" }], g, me, now)).toMatch(/^Still waiting on .+ for Who's in for Saturday dinner\.$/);
  });
});

describe("voice text helpers", () => {
  it("keeps the last words heard when the browser never marked them final", () => {
    expect(sentenceFrom("", " check me in ")).toBe("check me in");
    expect(sentenceFrom("spin the wheel", "spin the")).toBe("spin the wheel");
    expect(sentenceFrom("", "")).toBe("");
  });

  it("explains microphone and speech-service problems, and ignores silence", () => {
    expect(voiceProblem("no-speech", false)).toBeNull();
    expect(voiceProblem("aborted", true)).toBeNull();
    expect(voiceProblem("not-allowed", false)).toContain("microphone is blocked");
    expect(voiceProblem("service-not-allowed", true)).toContain("Dictation");
    expect(voiceProblem("audio-capture", false)).toContain("No microphone");
    expect(voiceProblem("network", false)).toContain("speech service");
  });

  it("splits a long reply into pieces every browser will finish saying", () => {
    const long = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} is here.`).join(" ");
    const pieces = speechChunks(long, 80);
    expect(pieces.length).toBeGreaterThan(3);
    expect(pieces.every((p) => p.length <= 80)).toBe(true);
    expect(pieces.join(" ")).toBe(long);
  });

  it("stops on stop words only when said on their own", () => {
    expect(STOP_WORDS.test("stop")).toBe(true);
    expect(STOP_WORDS.test("Thanks!")).toBe(true);
    expect(STOP_WORDS.test("stop the poll")).toBe(false);
  });
});
