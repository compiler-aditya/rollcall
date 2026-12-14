import { API_URL } from "../api";
import type { Group, MemberId } from "../types";
import { answersFromText, boardFor } from "./answers";
import { planFromText } from "./rules";
import { planToOpenUI, readPlan, unfence } from "../openui/codec";
import { planNames } from "../plan";
import { replyFromText } from "./reply";
import type { Answer, PlanDraft, PlanRequest, ReplyBlock } from "./schema";

function utcOffset(date: Date): string {
  const minutes = -date.getTimezoneOffset();
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

export interface Understood {
  /** New cards to make. */
  plan: PlanDraft;
  /** Things to do on cards that already exist. */
  answers: Answer[];
  /** Views that answer a question about the board. Empty when the speaker was not asking. */
  reply: ReplyBlock[];
  source: "ai" | "rules";
  /** The same result as an OpenUI Lang program: what the model wrote, or the rules planner's result written out. */
  program: string;
  /** Which service wrote it ("nebius" or "gateway"), when a model did. */
  provider?: string;
  model?: string;
}

/** What has arrived so far while a model is still writing. */
export interface Progress {
  /** The OpenUI Lang received so far. */
  program: string;
  /** Cards whose lines are complete. */
  plan: PlanDraft;
  /** Reply views whose lines are complete. */
  reply: ReplyBlock[];
  /** Cards the first line promised that have not arrived yet. */
  pending: number;
  provider: string | null;
}

/**
 * Work out what a sentence means for this group: new cards, answers on
 * existing cards, or both. Asks the server's AI first, which streams its
 * answer as OpenUI Lang: `onProgress` is called as each card's line arrives,
 * so the cards can be drawn while the model is still writing. Falls back to
 * the rules in the browser, where the user's own clock and timezone are right
 * there. It never throws.
 */
export async function understand(
  text: string,
  group: Group,
  onProgress?: (progress: Progress) => void,
  /** Who is speaking, so the model knows which items and seats are theirs. */
  me?: MemberId,
): Promise<Understood> {
  const sentence = text.slice(0, 400);
  const date = new Date();
  const members = group.members.map((m) => m.short);
  try {
    const board = boardFor(group, date.getTime(), me);
    const body: PlanRequest = {
      text: sentence,
      members,
      utcOffset: utcOffset(date),
      nowLocal: date.toLocaleString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
      currency: group.currency,
      board: board.length ? board : undefined,
      plans: planNames(group).slice(0, 12),
    };
    const res = await fetch(`${API_URL}/api/plan`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const type = res.headers.get("content-type") ?? "";
    if (res.ok && type.startsWith("text/plain") && res.body) {
      // A model is answering in OpenUI Lang. Read it as it arrives.
      const provider = res.headers.get("x-rollcall-planner");
      const model = res.headers.get("x-rollcall-model") ?? undefined;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let program = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        program += decoder.decode(value, { stream: true });
        if (onProgress) {
          const soFar = readPlan(program);
          if (soFar.ok) {
            onProgress({ program, plan: soFar.plan, reply: soFar.reply, pending: soFar.pending, provider });
          }
        }
      }
      program += decoder.decode();
      const read = readPlan(program);
      if (read.ok && (read.plan.cards.length > 0 || read.answers.length > 0 || read.reply.length > 0)) {
        return {
          plan: read.plan,
          answers: read.answers,
          reply: read.reply,
          source: "ai",
          program: unfence(program),
          provider: provider ?? undefined,
          model,
        };
      }
    }
  } catch {
    // Offline or the planner is down: the rules below still work.
  }

  // Without AI: a question about the board first, then an answer when it is
  // clear which card was meant, and only then new cards.
  const reply = replyFromText(sentence, group, date.getTime());
  const answers = reply.length > 0 ? [] : answersFromText(sentence, group, date.getTime());
  const plan: PlanDraft =
    reply.length > 0 || answers.length > 0
      ? { plan: null, cards: [] }
      : planFromText(sentence, { now: date.getTime(), members });
  // The rules planner's result goes through the same OpenUI Lang pipeline as a model's.
  const program = planToOpenUI(plan, answers, reply);
  onProgress?.({ program, plan, reply, pending: 0, provider: null });
  return { plan, answers, reply, source: "rules", program };
}
