# Rollcall: design, workflow and architecture

Rollcall is a shared planning board for a group of friends, a family, a team or a trip.
You say what the group needs in one sentence. Rollcall drafts the right cards (a poll, a guest list, a bring list), you check them, and everyone sees them. Then Rollcall does the follow-up: it nudges only the people who haven't answered, closes polls on time, sends the day-before reminder and writes a weekly recap.

This document covers the product workflow, the design system, how the code is built today, and the plan for real multi-user groups.

## 0. How a sentence becomes cards (OpenUI)

Every planner speaks OpenUI Lang, and one pipeline draws it.

1. **The library** (`src/lib/openui/spec.ts`) defines every card and every answer once. The Worker turns it into the system prompt; the browser parses with it.
2. **The Worker** (`worker/src/plan.ts`) sends the sentence to Nebius Token Factory (then OpenUI Gateway if that fails) and streams the model's OpenUI Lang straight back. With no key it answers "use the rules".
3. **The browser** (`src/lib/planner/client.ts`) re-parses the half-received program on every chunk. `readPlan` returns the cards whose lines are complete and counts the ones still to come.
4. **The Renderer** (`src/lib/openui/library.tsx`) draws those cards in Rollcall's own style while the stream is still open, and again in the preview before posting.
5. **The rules planner** runs in the browser when there is no model. Its result is written out as OpenUI Lang (`planToOpenUI`), so steps 3 and 4 are the same for both.
6. **Questions get views, not prose.** "Who hasn't answered?" comes back as reply views (`Tally("c1")`, `WhoIsLeft(null)`) in the same program. The views in `src/lib/openui/replies.tsx` read names and numbers from the live group, and their buttons fire OpenUI actions that the composer checks and applies.
7. **Code decides what must be true.** A draft only holds words. `materialize.ts` gives cards their ids and members, and `answers.ts` checks every answer against the real board.

## 1. Product workflow

### The weekly loop

| Day | Who | What happens |
|---|---|---|
| Mon | You | One sentence: "Plan dinner Saturday at 7, Thai or pizza." Four cards are drafted, you check them and tap Post. |
| Tue | Rollcall | **Nudge.** Two people haven't voted. Only they get an email. |
| Thu | Rollcall | **Result.** The poll closes at its deadline. Everyone hears "Thai wins, 4 to 2". A tie becomes a wheel. |
| Fri | Rollcall | **Reminder.** "Saturday at 7", plus what is still unclaimed on the bring list. |
| Sun | Rollcall | **Recap.** Up to five lines: what was decided, what's next, who still owes an answer. |

### The board

Cards are sorted into four sections, in this order:

1. **Pinned**: up to three cards, pinned for everyone.
2. **Needs you**: cards waiting on *your* answer (an unanswered poll, an unclaimed to-do, a note you haven't acknowledged).
3. **On the board**: everything else that is still live.
4. **Done**: closed polls, spun wheels, finished to-do lists, past events.

The section a card is in is computed from its state and the viewer, never stored. See `sections()` in `src/lib/selectors.ts`.

That is the **list view**, which phones always get. On wider screens the default is the **board view**: the same cards flow into as many columns as fit, in an order the group shares, and people rearrange them by dragging one onto another. The layout lives in `src/lib/grid.ts` and a move is the `card.move` action.

### The cards

| Group | Card | What people do with it |
|---|---|---|
| Decide | Poll | Vote for one option. Closes at a deadline. |
| Decide | When works | Tap every date that works. The best one is flagged. |
| Decide | Wheel | One spin picks a name. |
| Plan | Who's in | I'm in / Maybe / Can't. |
| Plan | Countdown | A ticket counting down to the event. |
| Plan | Bring list | Claim an item, or add one. |
| Plan | To-dos | Claim and tick off tasks. |
| Plan | Itinerary | A timed schedule. |
| Plan | Split costs | Add what you paid. Rollcall works out who pays whom. |
| Plan | Chip in | Say how much you're putting toward a goal. |
| Plan | Rides | Drivers offer seats. Everyone else takes one. |
| Plan | Place | Where to meet. Opens in a maps app. |
| Keep in touch | Note | An announcement with a "Got it" receipt. |
| Keep in touch | Link | A booking, a playlist, a document. |
| Keep in touch | Question | Everyone answers. You see others' answers after yours. |
| Keep in touch | Check-in | A daily streak grid for a challenge. |
| Keep in touch | Photo wall | Everyone's photos in one place. |

### Rules the AI lives by

These are enforced in code, not left to a prompt:

- **You stay in charge.** A typed plan of several cards opens as an editable preview (`DraftSheet`) before anything is posted. A single card, and anything said in voice mode, is posted straight away with an Undo, and every card can be edited afterwards.
- **It only does what the board allows.** When the model says "vote for this option on that card", the browser checks the card and the option exist before acting (`answersToActions`).
- **It never invents people.** The model only writes words. Names on a wheel come from the real member list or the real Yes list, filled in by `materialize()`.
- **It doesn't nag everyone.** A nudge goes only to people who haven't answered, at most once a day per card (`nudges()` in `automations.ts`).

## 2. Design system

The look is "paper and ink": a warm paper background, ink outlines, hard offset shadows, cobalt for actions and a yellow highlighter for emphasis. All tokens live in `src/app/globals.css` under `@theme`.

| Token | Value | Used for |
|---|---|---|
| `paper` | `#fbf6ec` | Page background |
| `ink` | `#1d1b18` | Text, borders, shadows |
| `cobalt` | `#2b4bee` | Primary buttons, selected state, links |
| `highlight` | `#ffe45c` | Highlighter, "Needs you", notes |
| `done` | `#1f9d6b` | Winners, finished items |
| `danger` | `#c8372d` | Destructive actions |
| `muted` | `#6b655c` | Secondary text |
| `sand` | `#efeae0` | Fills (poll bars, totals) |

- **Type:** Fraunces (display, 700 to 800) for headings and card titles. DM Sans for everything else.
- **Surfaces:** `.paper-card` is a white card with a 1.5px ink border, 16px radius and a `3px 3px 0` hard shadow.
- **Labels:** `.stamp` is the small uppercase tag naming a card's kind or status.
- **Motion:** cards "land" (`animate-land`), checks "pop", sheets slide up on phones and in from the right on desktop. All motion is disabled under `prefers-reduced-motion`.

**Mobile first.** The board is one column on phones and two from 768px. The ask bar is fixed to the bottom with safe-area padding. Detail and draft views are bottom sheets on phones and side panels on desktop. Inputs use 16px text so iOS doesn't zoom.

The product name lives in one file, `src/lib/brand.ts`.

## 3. Architecture today

The app has two halves that ship as one Cloudflare Worker. The pages (Next.js, built to static files) are the board, the planner and the demo. Everything on them is rendered in the browser. The API (the Worker's code, with one Durable Object per group) keeps shared groups, sends every change to everyone looking at them, and runs the optional AI planner. There is no landing page: the front page is the board itself. There is no sign-in: a shared group is reached by its private link.

```
src/
  app/
    (board)/              The demo board (the front page) and its log
    g/                    A shared group, opened by its private link: /g#<id>
  components/
    cards/                The 17 kinds of cards
    board/                Board, top bar, ask bar and voice, editor, sheets, log
    ui/                   Avatar, Sheet, Logo
  lib/
    types.ts              The data model
    reducer.ts            Every change to a group, as a pure function
    selectors.ts          Derived state: needs-you, tallies, settle-up
    automations.ts        Nudge, result, reminder, recap
    planner/              Sentence to draft cards and answers (rules + AI schema)
    grid.ts               The board's layout: an order turned into columns for any width
    store.tsx             The demo's store (localStorage, tab sync)
    api.ts                Where the API is (same address online, a port in development)
    live/
      wire.ts             What a browser may send, as checked schemas
      room.ts             The rules of a shared group, with no storage in them
      LiveProvider.tsx    A shared group's store (WebSocket, optimistic)
      local.ts            What this browser remembers: groups, keys, name
    seed.ts               The demo group
worker/
  src/index.ts            The API: start a group, connect to a group, plan
  src/group-room.ts       The Durable Object: one per group
  src/plan.ts             The AI planner: sentence in, draft cards out
  wrangler.jsonc          The Worker's configuration, including the static pages
public/_headers           Security headers for the pages
```

### 3.1 Data model

A `Group` has `members`, an ordered list of `cards` and a `log` of what the automations did. `Card` is a discriminated union of the seventeen kinds, each with its own state (votes, picks, claims, expenses). See `src/lib/types.ts`.

### 3.2 One write path: actions and a reducer

Every change is an `Action` such as `poll.vote`, `bring.claim` or `cards.post`, applied by one pure function:

```ts
reduce(group: Group, action: Action): Group
```

The reducer validates every write: you can't vote on a closed poll, take someone else's bring item, pin a fourth card or spin a wheel twice. An invalid or stale action returns the same group. New ids arrive on the action, so the reducer is deterministic.

This is the most important design decision. Because the reducer is pure and shared, the same code will run:

- in the browser today (the demo),
- on the server later, inside a transaction, as the authority,
- in the browser again, for instant optimistic updates.

### 3.3 The planner: one sentence to cards

```
sentence ──> POST /api/plan ──(AI configured?)── yes ──> model writes a PlanDraft (zod-validated)
                 │                                  │
                 no / error                         │
                 ▼                                  ▼
        rules planner (in the browser) ──> PlanDraft ──> DraftSheet (edit) ──> materialize() ──> cards.post
```

- A **draft** (`planner/schema.ts`) holds only words: titles, option labels, dates. It has no ids, no votes and no member ids.
- The **AI planner** (`worker/src/plan.ts`) calls Claude through the official Anthropic SDK with a structured output, so the reply always fits the draft schema. It is optional. Without `ANTHROPIC_API_KEY` it answers `plan: null`.
- **Answers** (`planner/answers.ts`): the same sentence can act on cards that already exist ("I'm in", "vote tacos", "I'll bring drinks"). The browser sends the model a short list of open cards (titles and options, nobody's answers), gets back ids, and checks every one against the real board before acting. Without AI, a few rules catch the common phrasings and only act when it is clear which card was meant.
- **Voice mode** (`components/board/useVoice.ts`) is the browser's own speech recognition feeding that same path, with the reply spoken back. No audio reaches the server.
- The **rules planner** (`planner/rules.ts`) is deterministic and runs in the browser, where the user's clock and timezone are correct. It is the fallback, so the feature works offline and never fails because a provider is down or out of credits.
- **`materialize()`** turns a draft into real cards. Code assigns ids, sets the creator, fills wheels from real members, and defaults a poll's deadline to two hours before the event.

### 3.4 Automations as pure functions

`chase(group, now)` and `recap(group, now)` return the `Action[]` they want applied. They don't touch storage or send email themselves. In the demo a button runs them. On a server a scheduled job runs them every 15 minutes and an email sender consumes the log entries they produce. Calling `chase` twice is safe: a card remembers when it was last nudged (`nudgedAt`) and reminded (`remindedAt`).

### 3.5 Two stores, one interface

The board reads a group through `useGroup()` and changes it with `dispatch(action)`. Two providers supply that:

- `GroupProvider` (`store.tsx`) is the demo. It keeps the group in `localStorage` and syncs between tabs.
- `LiveGroupProvider` (`live/LiveProvider.tsx`) is a shared group. It sends each action to the API and shows it at once while waiting for the answer.

Both load after mount, because the saved group, the link and the clock only exist in the browser. Components that read the group sit inside `<WhenReady>`.

### 3.6 Tests

`npm test` runs unit tests for the planner, the reducer, the selectors, the automations, the layout, editing, answering by voice, chat messages, the plan view, money, colours and stickers, and the shared-group rules (`src/lib/__tests__`). The logic is pure, so the tests need no browser and no Cloudflare. The Durable Object itself is thin, and was checked by hand against a local Worker with several browsers. It has no automated test yet.

## 4. Shared groups

Deployed as part of the one Worker (`npm run deploy`).

### One Worker for everything

`next build` writes the pages to `out/` as plain files, because nothing on them needs a server: the demo lives in the browser and a shared group is loaded over a WebSocket. Cloudflare serves those files directly and only runs the Worker's code for `/api/*`. So the pages and the API share one address, with no cross-site setup, and there is one thing to deploy.

This is why `cacheComponents` and `partialPrefetching` are off: Next.js does not support them with a static export. It is also why the planner endpoint moved out of the Next.js app and into the Worker.

```
 Browser A                    Cloudflare Worker                 Browser B
┌──────────────────┐         ┌──────────────────────────┐      ┌──────────────────┐
│ Board (React)    │  act    │ Durable Object: one per  │ did  │ Board (React)    │
│ shows it at once │ ──────> │ group                    │ ───> │ applies the same │
│                  │ <────── │  1. check the action     │      │ action           │
│ applies "did"    │  did    │  2. reduce()             │      └──────────────────┘
└──────────────────┘         │  3. save what changed    │
                             │  4. send to everyone     │
                             │ alarm: close due polls   │
                             └──────────────────────────┘
```

### Access without accounts

- **The link is the key.** Starting a group makes a random 22-character id (about 131 bits). It is never listed anywhere, so only people given the link can find the group. Two groups cannot see each other.
- **The id stays out of page requests.** The link is `/g#<id>`. Browsers never send the part after `#` when they load a page, so it is not in page logs, referrers or search engines. The browser then connects to the group's own address under `/api`.
- **Who you are.** The first time a browser opens a group it makes a secret key and keeps it. The server turns that key into your member id with a hash, so nobody can act as someone else, and coming back on the same browser makes you the same person. You only type a name.
- **Limits of this model.** Anyone with the link can join, read everything and remove cards. A different browser or cleared storage makes you a new member. There is no way yet to remove a member or change the link.
- **Sharing sends the link through someone else.** The WhatsApp and Telegram buttons open those apps with the message already written, link included. That is the point, but it means the link passes through that service, and anyone in that chat can join.
- **A UPI ID is visible to the whole group.** It is stored with the member, like their name, so that anyone who owes them can pay.

### How a change travels

1. The browser sends `{ t: "act", id, body }` over a WebSocket and shows the result straight away.
2. The Durable Object checks the body against a schema (`wire.ts`), checks the sender is a member (`room.ts`), and stamps `actor` and `at` itself. The browser never chooses who it is or what time it is.
3. It runs the same `reduce()` the browser uses, writes only the cards that changed, and sends `{ t: "did", action }` to every connected browser.
4. Each browser applies that action to its confirmed copy. The sender drops its optimistic copy when its own id comes back.

Because one object handles a group and takes actions one at a time, every browser replays the same actions in the same order and ends up with the same board. After a dropped connection the browser reconnects, gets a fresh copy of the group, and sends again whatever was not answered. The server remembers recent action ids for a day, so nothing is applied twice.

### Storage

Each group's Durable Object has its own SQLite database with three tables: `meta` (name, members, card order, log), `cards` (one row per card) and `acts` (recent action ids). An object that was never created writes nothing, so guessing ids costs no storage.

### Automations on the server

When a poll or a when-works card has a deadline, the object sets an alarm for it. The alarm runs `closeDue()`, the same function the demo uses, and sends the result to everyone. Nudges, reminders and the weekly recap are not run for shared groups yet, because there is no email: nobody has given an address.

### Limits and abuse

- 200 cards and 50 members per group, 100 browsers connected at once.
- 80 actions per browser every ten seconds, and messages over 1.6 MB are refused.
- Starting a group is limited to 10 a minute per address (per Cloudflare location, approximately).
- Only the app's own pages may use the API from a browser. `ALLOWED_ORIGINS` adds other sites, and is used for local development only.
- The AI planner is limited to 20 requests a minute per address, since each call costs money when a key is set.
- Photos are small images stored inside the card, at most 12 per card. Real photo storage (R2) comes later.

### Still to decide

| Need | Likely choice | Why |
|---|---|---|
| Email | Resend or Cloudflare Email Service | Needs people to give an address first. |
| Photos | Cloudflare R2 | Keeps images out of the group's database. |
| Protecting the AI endpoint | A spend cap on the key | `/api/plan` is rate limited per address but open to anyone. Input is capped at 400 characters and output is schema-validated. |

### The board's layout

Cards have an order, shared by the group, and no fixed position. `grid.ts` turns that order into columns for whatever width the screen is, so the same board is six columns on a wide monitor and one list on a phone, with no sideways scrolling. Dragging a card onto another sends `card.move` with the card it should sit before. An earlier version stored a pixel position per card, which only looked right on the screen it was arranged on.

### Editing

`card.edit` carries a card's new wording, and which plan it belongs to. The reducer keeps everything people have already done (votes, claims, answers) and drops only what pointed at something that was removed. A closed poll and a spun wheel can't be edited.

### Colours, stickers and the board's look

`look.ts` is a small fixed catalogue: eight paper colours for cards, 32 stickers (emoji, so nothing is downloaded), seven board backgrounds and four patterns. A card stores at most a colour id and three stickers (`card.style`). A group stores its look (`group.set` with `look`): background, pattern, and how cards without a chosen colour get one: by kind, by plan, or white. `cardColor()` works the answer out the same way on every screen, so nothing extra is stored per card.

Because everything is an id from the catalogue, the server can check it exactly (`wire.ts`), and nobody can put an unreadable colour, a huge image or markup on everyone's board. A test checks that ink and grey text keep at least 4.5:1 contrast on every colour.

The card's menu (`CardMenu`), the centred focus view (`Sheet` with `variant="center"`) and the photo viewer (`Lightbox`) are all drawn at the top of the page with a portal, because the board moves cards with CSS transforms, which would otherwise trap them inside the card.

### Sharing into a chat

`share.ts` writes the message for a card from the group's state: an invitation while nobody has answered, a nudge naming who is left once some have ("3 of 6 voted. Waiting on Mei, Leo and me."). The sender is written as "me". `ShareSheet` shows the message and offers WhatsApp (`wa.me`), Telegram (`t.me/share`), Copy and the phone's own share menu. Nothing is sent by the app itself, so there is no bot, no phone numbers and no cost.

A card link is `/g?card=<cardId>#<groupId>`. The card id is not secret; the group id still stays after the `#`. Someone who is not a member yet sees only that card (`CardLanding`). Their first tap is held, they are asked for a name, and then `member.join` and the held answer are sent together, in that order.

### The plan view

Cards can carry a plan name ("Saturday dinner"). `plan.ts` groups cards by plan and reads the facts out of them: when (a countdown, or a when-works card that has closed), where (a place card), what was decided (a closed poll, a spun wheel), who's in, who's bringing what, rides, costs, and a list of what is still open. Nothing new is stored: the plan is a way of reading the cards. Each plan can be sent to the chat as one message.

### Money

A group has a currency (`group.set`), chosen when it is started and guessed from the browser's language. Amounts are stored as whole numbers of the smallest unit and written with `money()`. The planner reads "₹500", "Rs 500" and "500 rupees" alike.

In a rupee group a member can save a UPI ID (`member.upi`, checked on the server to read like `name@bank`). Someone who owes them gets a Pay sheet with the amount, a `upi://pay` link, a QR code of the same link and the ID to copy. The app never touches the money and cannot tell whether a payment was made. Some UPI apps refuse payments started from a web page, which is why the QR code and the copyable ID are there.

## 5. Roadmap

1. **A custom domain**, and deploys from GitHub once the work is pushed.
2. **Manage a group**: remove a member, replace the link, leave. (Renaming and currency are done.)
3. **Real automations**: email addresses, nudges, reminders and the weekly recap.
4. **Board polish**: a thread of comments per card, undo for removing a card, stickers placed freely on the board, a cover photo per group.
5. **Reach people where they are**: web push, calendar export, then a Telegram bot that posts cards into the chat. (Share buttons for WhatsApp and Telegram are done.)
6. **Launch hardening**: bot protection, analytics, error monitoring, automated tests for the Durable Object.

## 6. What is not built yet

- A custom domain. The app deploys to a `workers.dev` address.
- Removing a member, replacing a group's link, or using the same identity on two devices.
- Paying by UPI has not been tried on a real phone, and the app cannot confirm a payment happened. Only rupee groups get a Pay button.
- Real email. The demo's log counts emails that would be sent and says they are simulated. Shared groups send none.
- Voice mode in Firefox, which has no speech recognition. The Claude path has not been run with a real key yet.
- The demo's photos are illustrated placeholders. In shared groups photos are small and stored inside the card.
