import { describe, expect, it } from "vitest";
import { chase, recap } from "../automations";
import { reduce, reduceAll, SYSTEM, type Action, type ActionBody } from "../reducer";
import { needsYou, sections, settleUp } from "../selectors";
import { demoGroup } from "../seed";
import { DAY } from "../time";
import type { Group, PollCard, SplitCard } from "../types";

const now = new Date(2026, 11, 13, 16, 0).getTime();
const as = (actor: string, body: ActionBody, at = now): Action => ({ ...body, actor, at }) as Action;
const card = <K extends string>(g: Group, id: string) => g.cards.find((c) => c.id === id) as Extract<Group["cards"][number], { kind: K }>;
let n = 0;
const opts = { newId: () => `x${++n}`, skip: "you" };

describe("reducer", () => {
  const g = demoGroup(now);

  it("records a vote and takes it back on a second tap", () => {
    const voted = reduce(g, as("you", { type: "poll.vote", cardId: "c-poll", optionId: "o1" }));
    expect(card<"poll">(voted, "c-poll").votes.you).toBe("o1");
    const undone = reduce(voted, as("you", { type: "poll.vote", cardId: "c-poll", optionId: "o1" }));
    expect(card<"poll">(undone, "c-poll").votes.you).toBeUndefined();
  });

  it("ignores votes on a closed poll and unknown options", () => {
    expect(reduce(g, as("you", { type: "poll.vote", cardId: "c-movie", optionId: "m2" }))).toBe(g);
    expect(reduce(g, as("you", { type: "poll.vote", cardId: "c-poll", optionId: "nope" }))).toBe(g);
  });

  it("lets you claim a free item but not take someone else's", () => {
    const claimed = reduce(g, as("you", { type: "bring.claim", cardId: "c-bring", itemId: "b1" }));
    expect(card<"bring">(claimed, "c-bring").items[0].by).toBe("you");
    expect(reduce(g, as("you", { type: "bring.claim", cardId: "c-bring", itemId: "b2" }))).toBe(g);
  });

  it("pins at most three cards", () => {
    const pinned = reduceAll(g, [
      as("you", { type: "card.pin", cardId: "c-poll", pinned: true }),
      as("you", { type: "card.pin", cardId: "c-rsvp", pinned: true }),
      as("you", { type: "card.pin", cardId: "c-bring", pinned: true }),
    ]);
    expect(pinned.cards.filter((c) => c.pinned)).toHaveLength(3);
  });

  it("only accepts a wheel result that is on the wheel, once", () => {
    expect(reduce(g, as("you", { type: "wheel.spin", cardId: "c-wheel", result: "Nobody" }))).toBe(g);
    const spun = reduce(g, as("you", { type: "wheel.spin", cardId: "c-wheel", result: "Mei" }));
    expect(card<"wheel">(spun, "c-wheel").result).toBe("Mei");
    expect(reduce(spun, as("you", { type: "wheel.spin", cardId: "c-wheel", result: "Leo" }))).toBe(spun);
  });
});

describe("selectors", () => {
  const g = demoGroup(now);

  it("knows which cards need you", () => {
    expect(needsYou(card(g, "c-poll"), "you", now)).toBe(true);
    expect(needsYou(card(g, "c-poll"), "sam", now)).toBe(false);
    expect(needsYou(card(g, "c-movie"), "you", now)).toBe(false);
    expect(needsYou(card(g, "c-itinerary"), "you", now)).toBe(false);
  });

  it("sorts the board into its four sections", () => {
    const s = sections(g.cards, "you", now);
    expect(s.pinned.map((c) => c.id)).toEqual(["c-note"]);
    expect(s.done.map((c) => c.id)).toEqual(["c-movie"]);
    expect(s.board.map((c) => c.id)).toEqual([
      "c-photos",
      "c-itinerary",
      "c-split",
      "c-countdown",
      "c-rides",
      "c-place",
      "c-link",
    ]);
    // The bill needs you until you tap what you had.
    expect(s.needsYou).toHaveLength(10);
    expect(s.needsYou.map((c) => c.id)).toContain("c-bill");
  });

  it("settles a split with the fewest obvious payments", () => {
    const transfers = settleUp(card<"split">(g, "c-split") as SplitCard, g.members);
    expect(transfers).toEqual([
      { from: "you", to: "priya", cents: 5500 },
      { from: "jordan", to: "priya", cents: 5500 },
      { from: "mei", to: "priya", cents: 5500 },
      { from: "leo", to: "priya", cents: 2000 },
      { from: "leo", to: "sam", cents: 3500 },
    ]);
    const paid = transfers.reduce((sum, t) => sum + t.cents, 0);
    expect(paid).toBe(5500 * 4);
  });
});

describe("automations", () => {
  const g = demoGroup(now);

  it("nudges only the people who haven't answered", () => {
    const actions = chase(g, now, opts);
    const entries = actions.flatMap((a) => (a.type === "log.add" ? a.entries : []));
    const poll = entries.find((e) => e.cardId === "c-poll")!;
    expect(poll.text).toBe('Nudged Mei and Leo on "Where should we eat?"');
    expect(poll.emails).toBe(2);
    expect(actions.every((a) => a.actor === SYSTEM)).toBe(true);
  });

  it("nudges a card at most once a day", () => {
    const after = reduceAll(g, chase(g, now, opts));
    expect(chase(after, now + 60_000, opts)).toEqual([]);
    const tomorrow = chase(after, now + DAY + 60_000, opts);
    expect(tomorrow.some((a) => a.type === "card.nudged")).toBe(true);
  });

  it("closes a poll at its deadline and announces the winner", () => {
    const deadline = card<"poll">(g, "c-poll").closesAt! + 1;
    const after = reduceAll(g, chase(g, deadline, opts));
    const poll = card<"poll">(after, "c-poll") as PollCard;
    expect(poll.closedAt).toBe(deadline);
    expect(poll.winnerId).toBe("o1");
    expect(after.log.some((e) => e.text === 'Thai Basil wins, 2 to 1 on "Where should we eat?"')).toBe(true);
  });

  it("turns a tie into a wheel", () => {
    const tied = reduce(g, as("mei", { type: "poll.vote", cardId: "c-poll", optionId: "o2" }));
    const deadline = card<"poll">(tied, "c-poll").closesAt! + 1;
    const after = reduceAll(tied, chase(tied, deadline, opts));
    const wheel = after.cards.find((c) => c.kind === "wheel" && c.title.startsWith("Tiebreak"));
    expect(wheel?.kind === "wheel" && wheel.names).toEqual(["Thai Basil", "Tony's Pizza"]);
    expect(card<"poll">(after, "c-poll").winnerId).toBeUndefined();
  });

  it("writes a recap of five lines at most", () => {
    const after = reduceAll(g, recap(g, now, opts));
    const entry = after.log[0];
    expect(entry.kind).toBe("recap");
    expect(entry.text).toBe("Weekly recap: Knives Out won, saturday dinner is next");
    expect(entry.lines!.length).toBeGreaterThan(1);
    expect(entry.lines!.length).toBeLessThanOrEqual(5);
  });
});
