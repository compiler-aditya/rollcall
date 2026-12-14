import { importRequestSchema, planRequestSchema, receiptRequestSchema } from "../../src/lib/planner/schema";
import { importSystemPrompt, receiptSystemPrompt, rollcallSystemPrompt } from "../../src/lib/openui/spec";

/**
 * The AI planner: one sentence in, an OpenUI Lang program out, streamed.
 * Served at POST /api/plan.
 *
 * The model answers in OpenUI Lang, using only the cards in the Rollcall
 * component library (src/lib/openui/spec.ts). The system prompt is generated
 * from that library, so the model cannot ask for a card that does not exist.
 * The answer is streamed straight to the browser, which parses it as it
 * arrives and shows each card the moment its line is complete.
 *
 * Inference runs on Nebius Token Factory, with OpenUI Gateway as a second
 * provider. Both speak the OpenAI chat-completions protocol, so one small
 * client serves both and there is no SDK in the Worker.
 *
 * The AI is optional. With no key configured, or if every provider fails
 * before its first word, this answers `plan: null` as JSON and the browser
 * falls back to the built-in rules planner. The model only writes words: the
 * browser turns drafts into real cards and checks every answer against the
 * real board before acting on it.
 */

/** Optional settings. Set them as secrets or vars on the Worker; none are needed. */
export interface PlannerEnv {
  /** A Nebius Token Factory key. This is the main planner. */
  NEBIUS_API_KEY?: string;
  /** Which Nebius model plans. */
  NEBIUS_MODEL?: string;
  /** Which Nebius model reads photos of bills. It has to see images. */
  NEBIUS_VISION_MODEL?: string;
  /** An OpenUI Gateway key. Used when Nebius is not set up or is down. */
  THESYS_API_KEY?: string;
  /** Which Gateway model plans. */
  GATEWAY_MODEL?: string;
  /** Set to "rules" to turn the AI planner off even when a key is present. */
  PLANNER?: string;
}

export const NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1";
export const DEFAULT_NEBIUS_MODEL = "deepseek-ai/DeepSeek-V4.1-Flash-1017";
export const DEFAULT_NEBIUS_VISION_MODEL = "google/gemma-3-27b-it";
export const FALLBACK_NEBIUS_VISION_MODEL = "nvidia/Nemotron-3.5-Super-VL";
export const GATEWAY_BASE_URL = "https://api.thesys.dev/v1";
export const DEFAULT_GATEWAY_MODEL = "openai/gpt-5";

export interface Provider {
  /** Shown to the user next to the cards: which service wrote them. */
  name: "nebius" | "gateway";
  baseURL: string;
  apiKey: string;
  model: string;
}

/** The providers to try, in order. Empty means "no AI here". `vision` picks models that can see images. */
export function providers(env: PlannerEnv, vision = false): Provider[] {
  if (env.PLANNER === "rules") return [];
  const list: Provider[] = [];
  const nebius = env.NEBIUS_API_KEY?.trim();
  if (nebius) {
    list.push({
      name: "nebius",
      baseURL: NEBIUS_BASE_URL,
      apiKey: nebius,
      model: vision
        ? env.NEBIUS_VISION_MODEL?.trim() || DEFAULT_NEBIUS_VISION_MODEL
        : env.NEBIUS_MODEL?.trim() || DEFAULT_NEBIUS_MODEL,
    });
  }
  // A second Nebius vision model, in case the first is busy or down.
  if (nebius && vision && !env.NEBIUS_VISION_MODEL?.trim()) {
    list.push({ name: "nebius", baseURL: NEBIUS_BASE_URL, apiKey: nebius, model: FALLBACK_NEBIUS_VISION_MODEL });
  }
  const gateway = env.THESYS_API_KEY?.trim();
  if (gateway) {
    list.push({
      name: "gateway",
      baseURL: GATEWAY_BASE_URL,
      apiKey: gateway,
      model: env.GATEWAY_MODEL?.trim() || DEFAULT_GATEWAY_MODEL,
    });
  }
  return list;
}

/**
 * Turns an OpenAI-style event stream ("data: {...}" lines) into plain text:
 * just the words the model wrote, in order.
 */
export function deltaText(): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  const flushLines = (controller: TransformStreamDefaultController<Uint8Array>, final: boolean) => {
    const lines = buffer.split("\n");
    buffer = final ? "" : (lines.pop() ?? "");
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const event = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string | null } }> };
        const text = event.choices?.[0]?.delta?.content;
        if (text) controller.enqueue(encoder.encode(text));
      } catch {
        // A line that is not JSON carries no words. Skip it.
      }
    }
  };
  return new TransformStream({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      flushLines(controller, false);
    },
    flush(controller) {
      buffer += decoder.decode();
      flushLines(controller, true);
    },
  });
}

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

/**
 * Headers for the streamed answer. `Content-Encoding: identity` matters: by
 * default the runtime gzips a text response, and gzip holds the words back
 * until the model has finished, so the cards would all arrive at once
 * instead of one by one.
 */
export function streamHeaders(base: HeadersInit, provider: Provider): Headers {
  const out = new Headers(base);
  out.set("content-type", "text/plain; charset=utf-8");
  out.set("content-encoding", "identity");
  out.set("cache-control", "no-store, no-transform");
  out.set("x-rollcall-planner", provider.name);
  out.set("x-rollcall-model", provider.model);
  return out;
}
const rules = (extra: HeadersInit) =>
  new Response(JSON.stringify({ plan: null, source: "rules" }), { headers: { ...JSON_HEADERS, ...extra } });

const problem = (error: string, status: number, extra: HeadersInit) =>
  new Response(JSON.stringify({ error }), { status, headers: { ...JSON_HEADERS, ...extra } });

/** The request body as JSON, or null if it is too long or not JSON. */
async function readJson(request: Request, max: number): Promise<{ body: unknown } | { tooLong: true }> {
  const text = await request.text();
  if (text.length > max) return { tooLong: true };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { body: null };
  }
}

type Message = { role: "system" | "user"; content: string | Array<Record<string, unknown>> };

/**
 * Ask each provider in turn and stream the first one that answers, as plain
 * OpenUI Lang. Null when none could, so the caller decides what that means.
 */
async function streamFirst(
  chain: Provider[],
  messages: Message[],
  options: { maxTokens: number; timeoutMs: number; label: string },
  headers: HeadersInit,
): Promise<Response | null> {
  for (const provider of chain) {
    try {
      const upstream = await fetch(`${provider.baseURL}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${provider.apiKey}` },
        body: JSON.stringify({ model: provider.model, messages, stream: true, temperature: 0.2, max_tokens: options.maxTokens }),
        signal: AbortSignal.timeout(options.timeoutMs),
      });
      if (!upstream.ok || !upstream.body) {
        console.error({ message: `${options.label}: provider refused`, provider: provider.name, status: upstream.status });
        continue;
      }
      return new Response(upstream.body.pipeThrough(deltaText()), { headers: streamHeaders(headers, provider) });
    } catch (error) {
      console.error({ message: `${options.label}: provider failed`, provider: provider.name, detail: String(error) });
    }
  }
  return null;
}

export async function plan(request: Request, env: PlannerEnv, headers: HeadersInit = {}): Promise<Response> {
  const read = await readJson(request, 20_000);
  if ("tooLong" in read) return problem("Too long", 400, headers);
  const parsed = planRequestSchema.safeParse(read.body);
  if (!parsed.success) return problem("Send { text, nowLocal, utcOffset, members }.", 400, headers);
  const { text: sentence, members, nowLocal, utcOffset, board, currency, plans } = parsed.data;

  const chain = providers(env);
  if (chain.length === 0) return rules(headers);

  const messages: Message[] = [
    { role: "system", content: rollcallSystemPrompt() },
    {
      role: "user",
      content: [
        `Now: ${nowLocal} (UTC offset ${utcOffset}).`,
        `Group members (first names): ${members.join(", ") || "unknown"}.`,
        `Money: every amount is a plain number in ${currency ?? "USD"}.`,
        `Open cards: ${board?.length ? JSON.stringify(board) : "none"}`,
        `Plans on the board: ${plans?.length ? JSON.stringify(plans) : "none"}`,
        `Sentence: """${sentence}"""`,
      ].join("\n"),
    },
  ];

  // A short, well-defined job, and the speaker is waiting.
  const streamed = await streamFirst(chain, messages, { maxTokens: 1200, timeoutMs: 25_000, label: "AI planner" }, headers);
  // Whatever went wrong, the browser's own planner still works.
  return streamed ?? rules(headers);
}

/**
 * A pasted group chat in, a board out: POST /api/import. The model drafts the
 * cards the chat was trying to sort out, with what each person said attached
 * as a quoted suggestion. There is no rules fallback: reading a chat needs AI.
 */
export async function importChat(request: Request, env: PlannerEnv, headers: HeadersInit = {}): Promise<Response> {
  const read = await readJson(request, 40_000);
  if ("tooLong" in read) return problem("That chat is too long. Paste the last few days of it.", 413, headers);
  const parsed = importRequestSchema.safeParse(read.body);
  if (!parsed.success) return problem("Paste a bit more of the chat.", 400, headers);
  const { chat, members, nowLocal, utcOffset, currency } = parsed.data;

  const chain = providers(env);
  if (chain.length === 0) return problem("Reading a chat needs the AI planner, which isn't set up here.", 503, headers);

  const messages: Message[] = [
    { role: "system", content: importSystemPrompt() },
    {
      role: "user",
      content: [
        `Now: ${nowLocal} (UTC offset ${utcOffset}).`,
        `Members: ${members.join(", ") || "unknown"}.`,
        `Money: every amount is a plain number in ${currency ?? "USD"}.`,
        "Chat:",
        '"""',
        chat,
        '"""',
      ].join("\n"),
    },
  ];
  const streamed = await streamFirst(chain, messages, { maxTokens: 2500, timeoutMs: 45_000, label: "Chat import" }, headers);
  return streamed ?? problem("Couldn't read the chat right now. Try again in a moment.", 502, headers);
}

/**
 * A photo of a bill in, one Bill card out: POST /api/receipt. A vision model on
 * Nebius reads every line; the browser checks the numbers and lets people fix
 * any before it is posted.
 */
export async function readReceipt(request: Request, env: PlannerEnv, headers: HeadersInit = {}): Promise<Response> {
  const read = await readJson(request, 3_200_000);
  if ("tooLong" in read) return problem("That photo is too big.", 413, headers);
  const parsed = receiptRequestSchema.safeParse(read.body);
  if (!parsed.success) return problem("Send a JPEG, PNG or WebP photo.", 400, headers);
  const { image, members, currency } = parsed.data;

  const chain = providers(env, true);
  if (chain.length === 0) return problem("Reading a bill needs the AI planner, which isn't set up here.", 503, headers);

  const messages: Message[] = [
    { role: "system", content: receiptSystemPrompt() },
    {
      role: "user",
      content: [
        {
          type: "text",
          text: [`Members: ${members.join(", ") || "unknown"}.`, `Money: amounts are plain numbers in ${currency ?? "USD"}.`, "Here is the bill:"].join("\n"),
        },
        { type: "image_url", image_url: { url: image } },
      ],
    },
  ];
  const streamed = await streamFirst(chain, messages, { maxTokens: 2000, timeoutMs: 60_000, label: "Bill reader" }, headers);
  return streamed ?? problem("Couldn't read the bill right now. Try again in a moment.", 502, headers);
}
