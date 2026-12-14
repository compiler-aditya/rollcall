import { describe, expect, it } from "vitest";
import { answersFromText, answersToActions, boardFor } from "../planner/answers";
import { planRequestSchema } from "../planner/schema";
import { reduce, type Action } from "../reducer";
import { demoGroup } from "../seed";
import type { BringCard, Group, PollCard, RsvpCard } from "../types";

const now = new Date(2026, 11, 14, 16, 0).getTime();
const g = demoGroup(now);
let n = 0;
const newId = () => `new${n++}`;
const apply = (group: Group, text: string, me = "you") => {
  const done = answersToActions(group, me, answersFromText(text, group, now), newId);
  const next = done.actions.reduce((acc, body) => reduce(acc, { ...body, actor: me, at: now } as Action), group);
  return { next, done };
};

describe("answering a card by saying it", () => {
  it("counts you in, and out, on the who's-in card", () => {
    const { next, done } = apply(g, "I'm in for Saturday dinner");
    expect((next.cards.find((c) => c.id === "c-rsvp") as RsvpCard).responses.you).toBe("in");
    expect(done.said[0]).toMatch(/^You're in for /);
    const out = apply(next, "sorry, can't make it").next;
    expect((out.cards.find((c) => c.id === "c-rsvp") as RsvpCard).responses.you).toBe("out");
  });

  it("does not flip an answer you already gave", () => {
    const first = apply(g, "count me in").next;
    const { next, done } = apply(first, "I'm in");
    expect(next).toBe(first);
    expect(done.actions).toEqual([]);
    expect(done.said).toHaveLength(1);
  });

  it("votes for the option you name", () => {
    const poll = g.cards.find((c) => c.id === "c-poll") as PollCard;
    const label = poll.options[1].label;
    const { next } = apply(g, `I vote for ${label}`);
    expect((next.cards.find((c) => c.id === "c-poll") as PollCard).votes.you).toBe(poll.options[1].id);
  });

  it("claims a bring-list item, or adds it when it isn't there", () => {
    const bring = g.cards.find((c) => c.id === "c-bring") as BringCard;
    const free = bring.items.find((i) => !i.by)!;
    const claimed = apply(g, `I'll bring the ${free.label.toLowerCase()}`).next;
    expect((claimed.cards.find((c) => c.id === "c-bring") as BringCard).items.find((i) => i.id === free.id)!.by).toBe("you");

    const added = apply(g, "I can bring a watermelon").next;
    const items = (added.cards.find((c) => c.id === "c-bring") as BringCard).items;
    expect(items[items.length - 1]).toMatchObject({ label: "Watermelon", by: "you" });
  });

  it("leaves it alone when it can't tell which card you mean", () => {
    const twoPolls: Group = {
      ...g,
      cards: [
        ...g.cards,
        { ...(g.cards.find((c) => c.id === "c-rsvp") as RsvpCard), id: "c-rsvp2", title: "Who's in for brunch on Sunday?" },
      ],
    };
    expect(answersFromText("I'm in", twoPolls, now)).toEqual([]);
    expect(answersFromText("I'm in for brunch", twoPolls, now)).toEqual([{ do: "rsvp", cardId: "c-rsvp2", value: "in" }]);
    expect(answersFromText("Plan dinner Saturday at 7", g, now)).toEqual([]);
  });

  it("ignores answers that point at cards or options that aren't there", () => {
    const done = answersToActions(
      g,
      "you",
      [
        { do: "vote", cardId: "c-poll", optionId: "made-up" },
        { do: "vote", cardId: "c-movie", optionId: "m1" },
        { do: "rsvp", cardId: "c-poll", value: "in" },
        { do: "claim", cardId: "c-bring", itemId: "nope" },
        { do: "pledge", cardId: "c-chipin", amount: -3 },
        { do: "answer", cardId: "nowhere", text: "hi" },
      ],
      newId,
    );
    expect(done.actions).toEqual([]);
    expect(done.said).toEqual([]);
  });

  it("handles what the AI can send back as well", () => {
    const done = answersToActions(
      g,
      "you",
      [
        { do: "pledge", cardId: "c-chipin", amount: 20 },
        { do: "ack", cardId: "c-note" },
        { do: "answer", cardId: "c-question", text: "  The dumplings  " },
        { do: "add_item", cardId: "c-todos", label: "Check the weather", claim: false },
      ],
      newId,
    );
    expect(done.actions.map((a) => a.type)).toEqual(["chipin.pledge", "note.ack", "question.answer", "todos.add"]);
    expect(done.actions[0]).toMatchObject({ cents: 2000 });
    expect(done.actions[2]).toMatchObject({ text: "The dumplings" });
  });
});

describe("what is sent to the model", () => {
  it("lists only open cards a person can answer, without anyone's answers", () => {
    const board = boardFor(g, now);
    expect(board.map((c) => c.id)).not.toContain("c-movie");
    // "when" and "split" are listed by title only, so a question about the board can point at them.
    expect(
      board.every((c) => ["poll", "bring", "todos", "rsvp", "question", "note", "chipin", "when", "split"].includes(c.kind)),
    ).toBe(true);
    expect(JSON.stringify(board)).not.toMatch(/votes|responses|pledges|seenBy|picks|expenses|cents/);
    expect(planRequestSchema.safeParse({ text: "hi", nowLocal: "Monday", utcOffset: "+05:30", members: ["Sam"], board }).success).toBe(true);
  });
});
