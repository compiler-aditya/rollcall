import { GROUP_ID, newGroup } from "../../src/lib/live/wire";
import { importChat, plan, readReceipt, type PlannerEnv } from "./plan";

export { GroupRoom } from "./group-room";

/**
 * The whole app on one Worker. The pages are static files (the web app's
 * build), served by Cloudflare before this code runs. This code is the API:
 *
 *   POST /api/groups          start a group, returns its secret id
 *   GET  /api/groups/:id/ws   open a live connection to a group
 *   POST /api/plan            draft cards from a sentence, streamed as OpenUI Lang (AI, optional)
 *   POST /api/import          turn a pasted group chat into cards, with what people said (AI)
 *   POST /api/receipt         read a photo of a bill into an itemised Bill card (AI, vision)
 *
 * There are no accounts. Knowing a group's id is what lets you in, so ids are
 * long, random and never listed anywhere.
 */

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function newGroupId(): string {
  let id = "";
  while (id.length < 22) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      // Skip the top values so every character is equally likely.
      if (byte < 248 && id.length < 22) id += ALPHABET[byte % 62];
    }
  }
  return id;
}

/**
 * Browsers always say which site a request came from. The app's own pages are
 * always allowed. Other sites must be listed in ALLOWED_ORIGINS (used for
 * local development, where the pages run on a different port). A request with
 * no Origin is not from a page, and gains nothing by being refused.
 */
function originOk(origin: string | null, self: string, env: Env): boolean {
  if (!origin || origin === self) return true;
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim());
  return allowed.includes("*") || allowed.includes(origin);
}

function cors(origin: string | null, self: string): HeadersInit {
  if (!origin || origin === self) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    if (!originOk(origin, url.origin, env)) return new Response("Origin not allowed", { status: 403 });

    const headers = { ...cors(origin, url.origin), "Cache-Control": "no-store" };
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
    // Nobody signs in, so the caller's address is the only thing there is to limit on.
    const who = request.headers.get("CF-Connecting-IP") ?? "unknown";

    const ai = url.pathname === "/api/plan" || url.pathname === "/api/import" || url.pathname === "/api/receipt";
    if (url.pathname === "/api/groups" || ai) {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    }

    if (url.pathname === "/api/groups") {
      const { success } = await env.CREATE_LIMIT.limit({ key: who });
      if (!success) return json({ error: "Too many new groups. Try again in a minute." }, 429);

      const text = await request.text();
      if (text.length > 2000) return json({ error: "Too long" }, 413);
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return json({ error: "Expected JSON" }, 400);
      }
      const parsed = newGroup.safeParse(body);
      const name = parsed.success ? parsed.data.name.trim().replace(/\s+/g, " ") : "";
      if (!parsed.success || !name) return json({ error: "A group needs a name" }, 400);

      const id = newGroupId();
      await env.GROUP_ROOM.getByName(id).create(id, name, parsed.data.emoji, parsed.data.currency);
      return json({ id }, 201);
    }

    if (ai) {
      // The model costs money per call, so this is limited more tightly.
      const { success } = await env.PLAN_LIMIT.limit({ key: who });
      if (!success) {
        return url.pathname === "/api/plan" ? json({ plan: null, source: "rules" }) : json({ error: "Too many in a row. Try again in a minute." }, 429);
      }
      const streamHeaders = {
        ...headers,
        // Lets the page read which planner answered when it runs on another port in development.
        "Access-Control-Expose-Headers": "x-rollcall-planner, x-rollcall-model",
      };
      const plannerEnv = env as Env & PlannerEnv;
      // Each streams OpenUI Lang as the model writes it.
      if (url.pathname === "/api/import") return importChat(request, plannerEnv, streamHeaders);
      if (url.pathname === "/api/receipt") return readReceipt(request, plannerEnv, streamHeaders);
      return plan(request, plannerEnv, streamHeaders);
    }

    const match = /^\/api\/groups\/([^/]+)\/ws$/.exec(url.pathname);
    if (match && request.method === "GET") {
      // Checked here so a wrong link never wakes a Durable Object.
      if (!GROUP_ID.test(match[1])) return new Response("Not found", { status: 404 });
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected a WebSocket", { status: 426 });
      }
      return env.GROUP_ROOM.getByName(match[1]).fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
