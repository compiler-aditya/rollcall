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

function nowLocal(date: Date): string {
  return date.toLocaleString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** How a streamed AI job ended: cards and views to show, or why there are none. */
export type Streamed =
  | { ok: true; plan: PlanDraft; reply: ReplyBlock[]; program: string; provider?: string; model?: string }
  | { ok: false; error: string };

/** Send a job to an AI endpoint and read its OpenUI Lang as it streams in. Never throws. */
async function streamProgram(path: string, body: unknown, onProgress: ((p: Progress) => void) | undefined, timeoutMs: number): Promise<Streamed> {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("text/plain") || !res.body) {
      const reason = (await res.json().catch(() => null)) as { error?: string } | null;
      return { ok: false, error: reason?.error ?? "Couldn't reach the planner. Try again in a moment." };
    }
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
        if (soFar.ok) onProgress({ program, plan: soFar.plan, reply: soFar.reply, pending: soFar.pending, provider });
      }
    }
    program += decoder.decode();
    const read = readPlan(program);
    if (read.ok && (read.plan.cards.length > 0 || read.reply.length > 0)) {
      return { ok: true, plan: read.plan, reply: read.reply, program: unfence(program), provider: provider ?? undefined, model };
    }
    return { ok: false, error: "Couldn't make sense of that. Try again." };
  } catch {
    return { ok: false, error: "Couldn't reach the planner. Check your connection and try again." };
  }
}

/**
 * Turn a pasted group chat into cards. What each person said comes back as
 * quoted suggestions on the cards, which count only once they confirm.
 */
export function importChat(chat: string, group: Group, onProgress?: (p: Progress) => void): Promise<Streamed> {
  const date = new Date();
  return streamProgram(
    "/api/import",
    {
      chat: chat.trim().slice(-16_000),
      members: group.members.map((m) => m.short),
      nowLocal: nowLocal(date),
      utcOffset: utcOffset(date),
      currency: group.currency,
    },
    onProgress,
    70_000,
  );
}

/** Read a photo of a bill into one Bill card, line by line. */
export function readReceipt(image: string, group: Group, onProgress?: (p: Progress) => void): Promise<Streamed> {
  return streamProgram("/api/receipt", { image, members: group.members.map((m) => m.short), currency: group.currency }, onProgress, 80_000);
}

/** A photo made small enough to send: the longest side at most `max` pixels, as a JPEG data URL. */
export async function shrinkPhoto(file: Blob, max = 1600, quality = 0.85): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", quality);
}

/** Does pasted text look like a group chat ("Name: message" lines), rather than one sentence? */
export function looksLikeChat(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 3) return false;
  const speaker = /^(?:\[?[\d/.,: -]+(?:[AP]M)?\]?\s*(?:-\s*)?)?[^:\n]{1,40}:\s\S/i;
  return lines.filter((l) => speaker.test(l.trim())).length >= Math.min(3, lines.length);
}
