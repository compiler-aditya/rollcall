# Rollcall

**The group chat admin you never have to be.**

Say what your group needs in one sentence. Rollcall answers with the cards themselves (a poll, a guest list, a bring list, a countdown), then chases whoever hasn't answered and posts the result.

> "Plan dinner Saturday at 7, Thai or pizza" becomes four cards you can tap, not a paragraph to read.

**Try it:** https://rollcall.aditya3dev.workers.dev

Built for **Burn The Chat**, the OpenUI Buildathon (Application track). Rollcall is the OpenUI rebuild of [Muster](https://github.com/compiler-aditya/muster): the same board, with the planner rewritten so the model answers in **OpenUI Lang** and inference runs on **Nebius Token Factory**.

## How OpenUI and Nebius are used

One sentence goes in. An OpenUI Lang program comes out, streamed, and is drawn as it arrives:

```
root = Plan("Saturday dinner", [poll, whosIn, bring, clock])
poll = Poll("Thai or pizza?", ["Thai", "Pizza"], null)
whosIn = WhosIn("Who's in for Saturday dinner?")
bring = BringList("What to bring", ["Drinks", "Dessert"])
clock = Countdown("Saturday dinner", "2026-12-19T19:00:00+05:30", null)
```

| Piece | What it does | Where |
|---|---|---|
| Component library | All 18 kinds of card, 7 answers, 26 commands, 9 reply views and `Said` (what someone wrote in a pasted chat), defined once with `defineComponent` and `createLibrary`. | `src/lib/openui/spec.ts` |
| System prompt | Generated from that library with `generateSystemPrompt`, so the model can only ask for cards that exist. | `src/lib/openui/spec.ts` |
| Inference | **Nebius Token Factory** first (`deepseek-ai/DeepSeek-V4.1-Flash-1017` for sentences and pasted chats, `google/gemma-3-27b-it` then `nvidia/Nemotron-3.5-Super-VL` for photos of bills), **OpenUI Gateway** second. All stream; the Worker passes the model's words straight through. | `worker/src/plan.ts` |
| Streaming parse | The browser parses the half-received program on every chunk with `createParser`. A card appears the moment its line is complete, and the cards still to come show as "writing the next card". | `src/lib/planner/client.ts`, `src/lib/openui/codec.ts` |
| Rendering | OpenUI's `<Renderer>` draws the plan with Rollcall's own card components, both while it streams and in the preview you check before posting. Edit a field and the preview is re-drawn from the new OpenUI Lang. | `src/lib/openui/library.tsx`, `Composer.tsx`, `DraftSheet.tsx` |
| One pipeline | The built-in rules planner (used when no key is set) writes its result as OpenUI Lang too, so the same parser and renderer handle both. | `planToOpenUI` in `src/lib/openui/codec.ts` |
| Safety | The model only writes words. Every card is checked against the app's own schema and a bad one is dropped by itself; ids, votes and people are decided by code, never by the model. | `readPlan` in `src/lib/openui/codec.ts` |

Press **View OpenUI Lang** in the preview to see the exact program behind the cards.

## Ask the board

The same bar answers questions about what is already there: "Who hasn't answered?", "What's winning for dinner?", "Who owes what?", "What needs me?".

The model replies in OpenUI Lang with **views**, not words:

```
root = Plan(null, [], [], [lead, votes, money])
lead = Say("Here is where the vote and the money stand.")
votes = Tally("c1")
money = Settle("c7")
```

A view only names a card. Every name, count and amount on screen is read from the live board by the view itself, so a reply cannot show a number the model made up, and it keeps updating while it is open. The views are `Say`, `WhoIsLeft`, `Tally`, `Headcount`, `Settle`, `Unclaimed`, `Agenda` and `NeedsMe` (`src/lib/openui/replies.tsx`).

Replies are interactive. Buttons fire OpenUI actions (`useTriggerAction`), which the composer turns into ordinary board actions after checking them: vote from the tally, answer from the headcount, take an unclaimed item, copy a nudge for the chat, or jump to the card. With no key, a built-in matcher handles the common questions through the same pipeline.

## Burn the chat: paste a group chat, get the board

Paste a messy WhatsApp, Telegram or iMessage chat (or tap **Turn a chat into a board**). Nebius reads it and writes the board the chat was trying to be: the dates, the options, rides, costs and who brings what. What each person already said comes along as a quote on the card it answers:

```
weekend = When("Which weekend works for Goa?", ["Sat 9 Jan", "Sat 16 Jan"], null, [w1, w2])
w1 = Said("Jordan", "Sat 16 Jan", "16th works for me, 9th I have a wedding")
w2 = Said("Leo", "Sat 9 Jan", "9th pls, 16th is my sister's thing")
```

**Nobody's answer is filled in for them.** A `Said` becomes a suggestion on the card, attributed to a real member and quoted in their own words, and it only counts once that person taps "That's right" (or goes away with "Not what I meant"). Names that aren't in the group are left out and listed, and money "someone" paid is never put on whoever pasted the chat. The server's rule that a posted card carries no answers still holds.

## Snap the bill: a photo becomes an itemised split

Tap the camera (or **Split a bill from a photo**). A vision model on Nebius Token Factory (`google/gemma-3-27b-it`, with `nvidia/Nemotron-3.5-Super-VL` as a fallback) reads every line into a `Bill` card. Models misread printed numbers far less often than they add them up, so the model copies the printed grand total and the app works out tax, service and tip from it. You check the lines in the preview, then everyone taps what they had: shared items are split between everyone on them, tax and tip follow what each person had, and the cents always add up (`billSummary` in `src/lib/selectors.ts`). Whoever paid gets paid back, with UPI in rupee groups. "I had the pad thai" and "I paid the bill" work by voice too.

## Catch me up

Rollcall remembers the board as you last saw it (in your browser only). Come back and a banner says how much changed; tap it, or ask "what did I miss?", for a live `CatchUp` view of what everyone else did: votes, RSVPs, claims, costs, new cards. It works out loud in voice mode.

## What works today

- **No landing page.** Opening the site puts you straight on a working board.
- **A board that fits any screen.** Cards flow into as many columns as there is room for: six on a wide monitor, three on a laptop, one list on a phone. Nothing ever scrolls sideways. Drag a card onto another to rearrange them, and the whole group sees the same order.
- **Shared groups with no sign-in.** Start a group and you get a private link. Anyone you send it to types a name and is in. Changes show up on everyone's screen at once.
- **18 kinds of cards**: poll, when works, wheel, who's in, countdown, bring list, to-dos, itinerary, split costs, split a bill, chip in, rides, place, note, link, question, check-in, photo wall.
- **Say it or type it.** One sentence makes the cards. A single card is posted straight away with an Undo. The same bar answers cards that are already there: "I'm in for Saturday", "vote tacos", "I'll bring drinks".
- **Voice mode.** Press the microphone and just talk. Anything you can tap, you can say: "I'm in", "the 19th works", "bought the firewood", "check me in", "spin the wheel", "I paid 40 for gas", "I'll ride with Jordan", "close the poll", "pin the cabin rules", "delete the movie poll" (with Undo), "show the list", "make the board blue". Several in one sentence work too. Questions ("who hasn't answered?") are answered out loud from the live board. It keeps listening until you say "stop". Works in Chrome, Edge and Safari (Safari needs Dictation turned on).
- **Quick to add and change.** A searchable menu of card kinds, an editor you can drive from the keyboard, and a pencil on every card to edit it after it's posted. Answers people already gave are kept.
- **Send it to the chat.** Every card has a Share button that writes the message for you and opens WhatsApp, Telegram or the phone's share menu. Once some people have answered, the message becomes a nudge that names who is left.
- **Answer from the link.** A shared card link opens just that card. Tap an answer, type your name once, and you're in the group with your answer counted.
- **The plan.** A third view next to Board and List: one summary per plan (when, where, who's in, who's bringing what, what's still open), ready to send as one message.
- **Your currency, and UPI.** Each group picks a currency. In a rupee group, people can add a UPI ID, and anyone who owes them gets a Pay button with the amount filled in, a QR code and the ID to copy.
- **A board you can make your own.** Cards come in soft paper colours, one per kind, and anyone can recolour a card or stick up to three stickers on it. "Quick looks" dress a card in one tap (Trip, Food, Party, Money, Game, Movie). The palette button changes the whole board: background, pattern, and whether cards are coloured by kind, by plan or left white. The whole group sees the same look.
- **Everything on the card, no hovering.** Each card has a Focus button and a menu (Focus, Edit, Colour and stickers, Send to the chat, Remove). Focus opens the card on its own in the middle of the screen. Photos open full screen, with arrow keys or a swipe to move between them.
- **Automations** (`/log`): nudge only the people who haven't answered, close polls and announce the winner (a tie becomes a wheel), day-before reminders, and a weekly recap.

The demo keeps its data in your browser. Shared groups live on Cloudflare: one Worker (in `worker/`) serves the pages as static files and is the API behind them. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design, how privacy works without accounts, and the roadmap.

## Run it

```bash
npm install
cp .env.example .env.development.local
cp worker/.dev.vars.example worker/.dev.vars
npm run worker:types
```

Then, in two terminals:

```bash
npm run dev
```

```bash
npm run worker
```

Open http://localhost:3000. To try a group as a second person, open its link on http://b.localhost:3000, which keeps its own storage.

| Script | What it does |
|---|---|
| `npm run dev` | The pages, with live reload, on port 3000 |
| `npm run worker` | The API (groups and planner) on port 8787 |
| `npm run worker:types` | Generate the Worker's types (needed once, and after changing `worker/wrangler.jsonc`) |
| `npm run build` | Build the pages into `out/` as static files |
| `npm run preview` | Build, then serve the whole app from the Worker on port 8787, as it runs online |
| `npm run deploy` | Build and deploy the whole app to Cloudflare |
| `npm test` | Unit tests for the planner, reducer, automations and shared-group rules |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, for the pages and the Worker |

## Deploy

```bash
npx wrangler login
```

```bash
npm run deploy
```

The app is one Worker named `rollcall`, separate from the original Muster deployment, with its own rate-limit counters. It needs no settings to run. It is live at https://rollcall.aditya3dev.workers.dev, with the planner on Nebius Token Factory.

The very first deploy on a Cloudflare account has to be run by a person in a terminal, because Wrangler asks for the account's workers.dev name. Do not deploy through the dashboard's "import a repository" screen: the Wrangler configuration is in `worker/`, not at the top of the repository.

## The AI planner (optional)

With no key, a built-in rules planner understands the common requests and answers in the browser. With a key, a model reads each sentence instead, which handles looser phrasing and several things said at once.

- **Nebius Token Factory** (main): add `NEBIUS_API_KEY=...` to `worker/.dev.vars`, or deployed: `npx wrangler secret put NEBIUS_API_KEY --config worker/wrangler.jsonc`. `NEBIUS_MODEL` picks the model.
- **OpenUI Gateway** (second): `THESYS_API_KEY=...` in the same places. `GATEWAY_MODEL` picks the model.

If Nebius refuses or is down, Gateway is tried; if both fail, the rules planner answers. When a key is set, the sentence, members' first names, and the titles and options of open cards are sent to that provider. Nobody's answers are sent.

## Stack

Next.js (App Router) · React · TypeScript · Tailwind CSS · OpenUI (`@openuidev/lang-core`, `@openuidev/react-lang`) · Nebius Token Factory · Zod · Vitest · Cloudflare Workers and Durable Objects

## Renaming

The product name lives in one file: `src/lib/brand.ts`.

## Credit

Inspired by [OurSpaces](https://github.com/thomasnguyen/ourspaces-app) (MIT).
