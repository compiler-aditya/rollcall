import { describe, expect, it } from "vitest";
import { closeDue } from "../automations";
import { KINDS } from "../kinds";
import { admit, diff, emptyGroup, LIMITS, nextDeadline } from "../live/room";
import { clientAction, clientMessage, GROUP_ID, newGroup } from "../live/wire";
import { MAX_MEMBERS, reduce, type Action } from "../reducer";
import { demoGroup } from "../seed";
import type { Group, PollCard } from "../types";

const now = new Date(2026, 11, 14, 10, 0).getTime();

/** A group with `names` already joined, as members m0, m1, ... */
function groupOf(...names: string[]): Group {
  return names.reduce(
    (group, name, i) => reduce(group, { type: "member.join", name, actor: `m${i}`, at: now }),
    emptyGroup("g".repeat(22), "Lake trip", "🛶"),
  );
}

const poll = (over: Partial<PollCard> = {}): PollCard => ({
  id: "p1",
  kind: "poll",
  title: "Where to eat?",
  createdBy: "nobody",
  createdAt: 1,
  options: [
    { id: "a", label: "Thai" },
    { id: "b", label: "Pizza" },
  ],
  votes: {},
  ...over,
});

describe("joining a shared group", () => {
  it("adds a member with a tidy name and the next colour", () => {
    const group = groupOf("  Aditya   Singh ", "Priya");
    expect(group.members.map((m) => [m.id, m.name, m.short])).toEqual([
      ["m0", "Aditya Singh", "Aditya"],
      ["m1", "Priya", "Priya"],
    ]);
    expect(group.members[0].color).not.toBe(group.members[1].color);
  });

  it("renames instead of adding the same person twice", () => {
    const group = reduce(groupOf("Sam"), { type: "member.join", name: "Samira", actor: "m0", at: now });
    expect(group.members).toHaveLength(1);
    expect(group.members[0].name).toBe("Samira");
  });

  it("ignores an empty name and stops at the member limit", () => {
    const group = groupOf("Sam");
    expect(reduce(group, { type: "member.join", name: "   ", actor: "x", at: now })).toBe(group);
    const full = groupOf(...Array.from({ length: MAX_MEMBERS }, (_, i) => `Person ${i}`));
    expect(reduce(full, { type: "member.join", name: "One more", actor: "late", at: now })).toBe(full);
  });
});

describe("what the server lets a browser do", () => {
  it("stamps who acted and when, whatever the browser claims", () => {
    const verdict = admit(groupOf("Sam"), "m0", { type: "rsvp.set", cardId: "c", value: "in", actor: "m9", at: 5 }, now);
    expect(verdict).toEqual({ ok: true, action: { type: "rsvp.set", cardId: "c", value: "in", actor: "m0", at: now } });
  });

  it("lets anyone with the link join, but only members act", () => {
    const group = groupOf("Sam");
    expect(admit(group, "stranger", { type: "member.join", name: "Lee" }, now).ok).toBe(true);
    expect(admit(group, "stranger", { type: "card.remove", cardId: "c" }, now)).toEqual({ ok: false, why: "outsider" });
  });

  it("refuses the automations' own actions and anything malformed", () => {
    const group = groupOf("Sam");
    for (const raw of [
      { type: "log.add", entries: [] },
      { type: "card.nudged", cardId: "c" },
      { type: "poll.vote", cardId: "c" },
      { type: "poll.vote", cardId: "c", optionId: "x".repeat(41) },
      { type: "nope" },
      null,
      "poll.vote",
    ]) {
      expect(admit(group, "m0", raw, now)).toEqual({ ok: false, why: "bad" });
    }
  });

  it("makes a posted card the poster's own and drops server-owned fields", () => {
    const sneaky = { ...poll(), pinned: true, closedAt: 5, nudgedAt: 5, winnerId: "a" };
    const verdict = admit(groupOf("Sam"), "m0", { type: "cards.post", cards: [sneaky] }, now);
    expect(verdict.ok).toBe(true);
    if (!verdict.ok || verdict.action.type !== "cards.post") return;
    expect(verdict.action.cards[0]).toEqual({ ...poll(), createdBy: "m0", createdAt: now });
  });

  it("accepts every kind of card there is", () => {
    const demo = demoGroup(now);
    const kinds = new Set<string>();
    for (const card of demo.cards) {
      // The demo's photos are bundled files, and its rides and pledges are
      // already filled in. In a shared group those three kinds start empty.
      const posted =
        card.kind === "photos"
          ? { ...card, photos: [] }
          : card.kind === "rides"
            ? { ...card, rides: [] }
            : card.kind === "chipin"
              ? { ...card, pledges: {} }
              : card.kind === "bill"
                ? { ...card, items: card.items.map((i) => ({ ...i, by: [] })) }
                : card;
      const verdict = admit(demo, "you", { type: "cards.post", cards: [posted] }, now);
      expect(verdict.ok, `${card.kind} card should be accepted`).toBe(true);
      kinds.add(card.kind);
    }
    expect(kinds.size).toBe(KINDS.length);
  });

  it("only takes small images as photos, a few at a time", () => {
    const photo = (src: string) => ({ type: "photos.add", cardId: "c", photos: [{ id: "p", src }] });
    expect(clientAction.safeParse(photo("data:image/jpeg;base64,AAAA")).success).toBe(true);
    expect(clientAction.safeParse(photo("https://example.com/a.jpg")).success).toBe(false);
    expect(clientAction.safeParse(photo("data:text/html;base64,AAAA")).success).toBe(false);
    expect(clientAction.safeParse(photo(`data:image/jpeg;base64,${"A".repeat(300_001)}`)).success).toBe(false);
  });

  it("says when the group is full", () => {
    let group = groupOf("Sam");
    const cards = Array.from({ length: LIMITS.cards }, (_, i) => poll({ id: `p${i}` }));
    group = { ...group, cards };
    expect(admit(group, "m0", { type: "cards.post", cards: [poll({ id: "extra" })] }, now)).toEqual({
      ok: false,
      why: "full",
    });
  });
});

describe("messages and ids", () => {
  it("knows a group id from a wrong link", () => {
    expect(GROUP_ID.test("5skO8V8qmMbh9SgtHA1fkN")).toBe(true);
    expect(GROUP_ID.test("short")).toBe(false);
    expect(GROUP_ID.test("5skO8V8qmMbh9SgtHA1fk/")).toBe(false);
  });

  it("checks the envelope before the action inside it", () => {
    expect(clientMessage.safeParse({ t: "hello", key: "ab".repeat(24) }).success).toBe(true);
    expect(clientMessage.safeParse({ t: "hello", key: "nope" }).success).toBe(false);
    expect(clientMessage.safeParse({ t: "act", id: "abc123", body: { anything: true } }).success).toBe(true);
    expect(clientMessage.safeParse({ t: "act", body: {} }).success).toBe(false);
  });

  it("needs a name to start a group", () => {
    expect(newGroup.safeParse({ name: "Lake trip", emoji: "🛶" }).success).toBe(true);
    expect(newGroup.safeParse({ name: "", emoji: "🛶" }).success).toBe(false);
    expect(newGroup.safeParse({ name: "x".repeat(61), emoji: "🛶" }).success).toBe(false);
  });
});

describe("saving and deadlines", () => {
  it("writes only the cards that changed", () => {
    let group = groupOf("Sam", "Priya");
    group = reduce(group, { type: "cards.post", cards: [poll({ id: "p1" }), poll({ id: "p2" })], actor: "m0", at: now });
    const voted = reduce(group, { type: "poll.vote", cardId: "p2", optionId: "a", actor: "m1", at: now });
    expect(diff(group, voted)).toEqual({ changed: [voted.cards.find((c) => c.id === "p2")], removed: [], meta: false });

    const removed = reduce(voted, { type: "card.remove", cardId: "p1", actor: "m0", at: now });
    expect(diff(voted, removed)).toEqual({ changed: [], removed: ["p1"], meta: true });

    const joined = reduce(removed, { type: "member.join", name: "Lee", actor: "m2", at: now });
    expect(diff(removed, joined)).toEqual({ changed: [], removed: [], meta: true });
  });

  it("finds the next deadline and closes what is due, without emails", () => {
    let group = groupOf("Sam", "Priya");
    const cards = [poll({ id: "soon", closesAt: now + 1000 }), poll({ id: "later", closesAt: now + 9000 }), poll({ id: "open" })];
    group = reduce(group, { type: "cards.post", cards, actor: "m0", at: now });
    group = reduce(group, { type: "poll.vote", cardId: "soon", optionId: "b", actor: "m1", at: now });
    expect(nextDeadline(group)).toBe(now + 1000);

    let n = 0;
    const actions: Action[] = closeDue(group, now + 1000, { newId: () => `log${n++}`, quiet: true });
    const after = actions.reduce(reduce, group);
    const soon = after.cards.find((c) => c.id === "soon") as PollCard;
    expect(soon.winnerId).toBe("b");
    expect(after.log[0]).toMatchObject({ kind: "result", emails: 0, text: 'Pizza wins, 1 to 0 on "Where to eat?"' });
    expect(nextDeadline(after)).toBe(now + 9000);
  });

  it("leaves the demo's own behaviour alone", () => {
    const demo = demoGroup(now);
    const verdict = admit(demo, "you", { type: "card.pin", cardId: demo.cards[0].id, pinned: false }, now);
    expect(verdict.ok).toBe(true);
  });
});
