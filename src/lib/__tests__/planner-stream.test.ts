import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_NEBIUS_MODEL,
  NEBIUS_BASE_URL,
  deltaText,
  plan,
  providers,
  streamHeaders,
} from "../../../worker/src/plan";
import { readPlan } from "../openui/codec";

const sse = (chunks: string[]) =>
  chunks.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join("") +
  "data: [DONE]\n\n";

async function throughDeltaText(parts: string[]): Promise<string> {
  const encoder = new TextEncoder();
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    },
  });
  return new Response(source.pipeThrough(deltaText())).text();
}

const request = (body: unknown) =>
  new Request("https://rollcall.test/api/plan", { method: "POST", body: JSON.stringify(body) });
const ask = {
  text: "Plan dinner Saturday at 7, Thai or pizza",
  nowLocal: "Monday, December 14, 2026, 4:00 PM",
  utcOffset: "+05:30",
  members: ["Mei", "Sam"],
};
const PROGRAM = [
  'root = Plan("Saturday dinner", [poll, whosIn])',
  'poll = Poll("Thai or pizza?", ["Thai", "Pizza"], null)',
  'whosIn = WhosIn("Who\'s in?")',
].join("\n");

afterEach(() => vi.unstubAllGlobals());

describe("the planner's providers", () => {
  it("has no AI without a key, and none when turned off", () => {
    expect(providers({})).toEqual([]);
    expect(providers({ NEBIUS_API_KEY: "  " })).toEqual([]);
    expect(providers({ NEBIUS_API_KEY: "k", PLANNER: "rules" })).toEqual([]);
  });

  it("tries Nebius first, then OpenUI Gateway", () => {
    const chain = providers({ NEBIUS_API_KEY: "n", THESYS_API_KEY: "g", NEBIUS_MODEL: " my/model " });
    expect(chain.map((p) => p.name)).toEqual(["nebius", "gateway"]);
    expect(chain[0]).toMatchObject({ baseURL: NEBIUS_BASE_URL, apiKey: "n", model: "my/model" });
    expect(providers({ NEBIUS_API_KEY: "n" })[0].model).toBe(DEFAULT_NEBIUS_MODEL);
    expect(providers({ THESYS_API_KEY: "g" }).map((p) => p.name)).toEqual(["gateway"]);
  });
});

describe("reading a model's event stream", () => {
  it("keeps only the words, in order", async () => {
    expect(await throughDeltaText([sse(["root = ", "Plan(null, ", "[])"])])).toBe("root = Plan(null, [])");
  });

  it("copes with events split across network chunks and with junk lines", async () => {
    const whole = `: keep-alive\n\n${sse(["Hel", "lo"])}data: not json\n\n`;
    const pieces = [whole.slice(0, 17), whole.slice(17, 40), whole.slice(40, 41), whole.slice(41)];
    expect(await throughDeltaText(pieces)).toBe("Hello");
  });
});

describe("POST /api/plan", () => {
  it("answers 'use the rules' as JSON when no AI is set up", async () => {
    const res = await plan(request(ask), {});
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ plan: null, source: "rules" });
  });

  it("rejects a malformed request", async () => {
    const res = await plan(request({ text: "" }), { NEBIUS_API_KEY: "k" });
    expect(res.status).toBe(400);
  });

  it("streams the model's OpenUI Lang, built from the library's own prompt", async () => {
    const fetchMock = vi.fn(async (...args: [string, RequestInit]) => {
      void args;
      return new Response(sse([PROGRAM.slice(0, 30), PROGRAM.slice(30, 90), PROGRAM.slice(90)]), {
        headers: { "content-type": "text/event-stream" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await plan(request(ask), { NEBIUS_API_KEY: "secret" });
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(res.headers.get("x-rollcall-planner")).toBe("nebius");
    // Not compressed, so the words are not held back until the end.
    expect(res.headers.get("content-encoding")).toBe("identity");
    const program = await res.text();
    expect(program).toBe(PROGRAM);
    expect(readPlan(program).plan.cards.map((c) => c.kind)).toEqual(["poll", "rsvp"]);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${NEBIUS_BASE_URL}/chat/completions`);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer secret");
    const sent = JSON.parse(String(init.body));
    expect(sent.stream).toBe(true);
    expect(sent.messages[0].content).toContain("root = Plan(");
    expect(sent.messages[0].content).toContain("BringList(");
    expect(sent.messages[1].content).toContain("Thai or pizza");
    // The key never appears in what is sent as a message.
    expect(JSON.stringify(sent)).not.toContain("secret");
  });

  it("sets each streaming header once, even when the caller already set it", () => {
    const h = streamHeaders(
      { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "http://localhost:3100" },
      { name: "nebius", baseURL: NEBIUS_BASE_URL, apiKey: "k", model: "m" },
    );
    expect(h.get("cache-control")).toBe("no-store, no-transform");
    expect(h.get("access-control-allow-origin")).toBe("http://localhost:3100");
    expect(h.get("content-encoding")).toBe("identity");
  });

  it("falls through to the next provider, then to the rules", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.startsWith(NEBIUS_BASE_URL)) return new Response("down", { status: 503 });
        return new Response(sse([PROGRAM]), { headers: { "content-type": "text/event-stream" } });
      }),
    );
    const res = await plan(request(ask), { NEBIUS_API_KEY: "n", THESYS_API_KEY: "g" });
    expect(res.headers.get("x-rollcall-planner")).toBe("gateway");
    expect(await res.text()).toBe(PROGRAM);
    expect(calls).toHaveLength(2);

    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 500 })));
    const fallback = await plan(request(ask), { NEBIUS_API_KEY: "n" });
    expect(await fallback.json()).toEqual({ plan: null, source: "rules" });
  });
});
