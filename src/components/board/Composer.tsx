"use client";

import { ArrowUp, AudioLines, Camera, Flame, LoaderCircle, Mic, MicOff, Sparkles, Square, X } from "lucide-react";
import { Renderer } from "@openuidev/react-lang";
import { useMemo, useRef, useState } from "react";
import { BRAND } from "@/lib/brand";
import { currencyOf } from "@/lib/money";
import { BoardLookup, rollcallLibrary, type OpenCard } from "@/lib/openui/library";
import { REPLY_ACTION } from "@/lib/openui/replies";
import { cardMessage, groupNudge, withLink } from "@/lib/share";
import { answersToActions, boardFor, type BoardEffect } from "@/lib/planner/answers";
import { speakReply } from "@/lib/planner/speak";
import { importChat, looksLikeChat, readReceipt, shrinkPhoto, understand, type Progress } from "@/lib/planner/client";
import { useSeen } from "@/lib/seen";
import { materialize } from "@/lib/planner/materialize";
import type { PlanDraft } from "@/lib/planner/schema";
import { useGroup } from "@/lib/store";
import { ImportSheet } from "./ImportSheet";
import { useVoice } from "./useVoice";

/** Where a draft came from, so the preview can say so. */
export type DraftOrigin = "chat" | "photo";

/** Examples to tap. The amounts are written in the group's own currency. */
function suggestions(code: string | undefined): string[] {
  const { symbol, quick } = currencyOf(code);
  return [
    "Plan dinner Saturday at 7, Thai or pizza",
    "Who hasn't answered?",
    "What needs me?",
    "Poll: pizza or tacos tonight?",
    "Who's in for hiking Sunday?",
    "Carpool to the lake on Saturday",
    `Chip in ${symbol}${quick[2] * 2} for the cabin deposit`,
    `Split the cabin: ${symbol}${quick[2] * 5}`,
  ];
}

/** The time when a sentence is acted on. Only called from event handlers, never while rendering. */
const clock = () => Date.now();

/** "Voted Tacos. Posted: Who's driving?" Each part ends in a full stop unless it already ends a sentence. */
function sentences(parts: string[]): string {
  return parts.map((p) => (/[.?!]$/.test(p) ? p : `${p}.`)).join(" ");
}

/**
 * The ask bar pinned to the bottom of the board. Type or say what the group
 * needs, or answer what's already there ("I'm in for Saturday").
 */
export function Composer({
  onDraft,
  onPosted,
  onView,
  onOpen,
  onShare,
  replyRequest = null,
  floating = false,
}: {
  /** A whole plan (several cards) that was typed opens as a preview first. */
  onDraft: (draft: { plan: PlanDraft; source: "ai" | "rules"; program?: string; provider?: string; origin?: DraftOrigin }) => void;
  /** A card that was posted straight away. This says which one. */
  onPosted: (cardId: string) => void;
  /** "Show the list": switch the board view. */
  onView: (view: "board" | "list" | "plan") => void;
  /** "Show me the cabin rules": open a card on its own. */
  onOpen: (cardId: string) => void;
  /** "Send the poll to the chat": open the share sheet for a card. */
  onShare: (cardId: string) => void;
  /** Show a reply without asking anything, e.g. "catch me up" from the board's banner. A new key shows it again. */
  replyRequest?: { key: number; program: string } | null;
  /** On the board the bar floats with nothing behind it. In the list it sits on a fade. */
  floating?: boolean;
}) {
  const { group, me, now, dispatch, newId, toast } = useGroup();
  const seen = useSeen();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // What the planner has written so far, as OpenUI Lang. Drawn while it is still arriving.
  const [live, setLive] = useState<Progress | null>(null);
  // What the live panel says it is doing: writing cards, reading a chat, reading a bill.
  const [liveLabel, setLiveLabel] = useState("Writing the cards");
  // A finished reply to a question about the board. It stays up, reading live data, until closed.
  const [answer, setAnswer] = useState<{ program: string; provider?: string } | null>(null);
  // The "turn a chat into a board" sheet, with what was pasted to open it.
  const [importing, setImporting] = useState<string | null>(null);
  const photo = useRef<HTMLInputElement>(null);

  // A reply asked for from outside (the catch-up banner) shows once per key.
  const [shownRequest, setShownRequest] = useState<number | null>(null);
  if (replyRequest && replyRequest.key !== shownRequest) {
    setShownRequest(replyRequest.key);
    setAnswer({ program: replyRequest.program });
  }

  /** A pasted chat: drafts the cards it was trying to sort out, with what people said. */
  const runImport = async (chat: string) => {
    setImporting(null);
    setAnswer(null);
    setBusy(true);
    setLiveLabel("Reading your chat");
    try {
      const result = await importChat(chat, group, setLive);
      if (result.ok && result.plan.cards.length > 0) {
        onDraft({ plan: result.plan, source: "ai", program: result.program, provider: result.provider, origin: "chat" });
      } else {
        toast(result.ok ? "Couldn't find anything to plan in that chat." : result.error);
      }
    } finally {
      setLive(null);
      setLiveLabel("Writing the cards");
      setBusy(false);
    }
  };

  /** A photo of a bill: read line by line into a Bill card to check before posting. */
  const runReceipt = async (file: File) => {
    setAnswer(null);
    setBusy(true);
    setLiveLabel("Reading the bill");
    try {
      let image: string;
      try {
        image = await shrinkPhoto(file);
      } catch {
        toast("Couldn't open that photo. Try a JPEG or PNG.");
        return;
      }
      const result = await readReceipt(image, group, setLive);
      if (result.ok && result.plan.cards.some((c) => c.kind === "bill")) {
        onDraft({ plan: result.plan, source: "ai", program: result.program, provider: result.provider, origin: "photo" });
      } else if (result.ok && result.reply[0]?.view === "say") {
        toast(result.reply[0].text);
      } else {
        toast(result.ok ? "Couldn't read a bill in that photo. Try a clearer one." : result.error);
      }
    } finally {
      setLive(null);
      setLiveLabel("Writing the cards");
      setBusy(false);
      if (photo.current) photo.current.value = "";
    }
  };

  /**
   * Buttons inside a reply fire OpenUI actions. Each one becomes the same
   * board action a tap on the card itself would be, after checking the card
   * and option still exist.
   */
  const onReplyAction = (event: { type: string; params?: Record<string, unknown> }) => {
    const cardId = typeof event.params?.cardId === "string" ? event.params.cardId : null;
    const card = cardId ? group.cards.find((c) => c.id === cardId) : undefined;
    switch (event.type) {
      case REPLY_ACTION.open:
        if (card) {
          setAnswer(null);
          onPosted(card.id);
        }
        break;
      case REPLY_ACTION.vote: {
        const optionId = String(event.params?.optionId ?? "");
        if (card?.kind === "poll" && card.options.some((o) => o.id === optionId)) {
          dispatch({ type: "poll.vote", cardId: card.id, optionId });
        }
        break;
      }
      case REPLY_ACTION.rsvp: {
        const value = event.params?.value;
        if (card?.kind === "rsvp" && (value === "in" || value === "maybe" || value === "out")) {
          dispatch({ type: "rsvp.set", cardId: card.id, value });
        }
        break;
      }
      case REPLY_ACTION.claim: {
        const itemId = String(event.params?.itemId ?? "");
        if (card?.kind === "bring" && card.items.some((i) => i.id === itemId && !i.by)) {
          dispatch({ type: "bring.claim", cardId: card.id, itemId });
        } else if (card?.kind === "todos" && card.items.some((i) => i.id === itemId && !i.by)) {
          dispatch({ type: "todos.claim", cardId: card.id, itemId });
        }
        break;
      }
      case REPLY_ACTION.nudge: {
        const message = card ? cardMessage(card, group, me, Date.now()) : groupNudge(group, me, Date.now());
        void navigator.clipboard
          ?.writeText(withLink(message, window.location.href))
          .then(() => toast("Nudge copied. Paste it in the group chat."))
          .catch(() => toast("Couldn't copy. Use Send to the chat on the card instead."));
        break;
      }
    }
  };

  // Lets an answer chip ("Vote: Tacos") name the open card it is about.
  const lookup = useMemo(() => {
    const open = new Map<string, OpenCard>(
      boardFor(group, now).map((card) => [card.id, { title: card.title, options: card.options }]),
    );
    return (cardId: string) => open.get(cardId);
  }, [group, now]);

  /**
   * Act on one sentence and say what happened. Typed plans of several cards
   * stop for a look first. Spoken ones go straight up, because there is
   * nobody at the keyboard to press Post. Either way there is an Undo.
   */
  const handle = async (sentence: string, spoken: boolean): Promise<string> => {
    setAnswer(null);
    const result = await understand(sentence, group, setLive, me);
    setLive(null);
    const done = answersToActions(group, me, result.answers, newId, clock());
    done.actions.forEach(dispatch);
    const said = [...done.said];
    const undo = applyEffects(done.effects);

    const drafts = result.plan.cards;
    if (drafts.length > 1 && !spoken) {
      onDraft({ plan: result.plan, source: result.source, program: result.program, provider: result.provider });
      if (said.length) toast(sentences(said));
      return said.length ? `${sentences(said)} Check the ${drafts.length} cards.` : `Check the ${drafts.length} cards.`;
    }
    if (drafts.length > 0) {
      const cards = materialize(result.plan, { group, actor: me, now: clock(), newId });
      if (cards.length > 0) {
        dispatch({ type: "cards.post", cards });
        onPosted(cards[0].id);
        said.push(
          cards.length === 1
            ? `Posted: ${cards[0].title}`
            : `Posted ${cards.length} cards${result.plan.plan ? ` for ${result.plan.plan}` : ""}`,
        );
        toast(sentences(said), {
          label: "Undo",
          run: () => cards.forEach((card) => dispatch({ type: "card.remove", cardId: card.id })),
        });
        return sentences(said);
      }
    }

    if (result.reply.length > 0) {
      // A question about the board: the answer is drawn above the bar, from live data.
      // Out loud, the same live data is read as sentences.
      setAnswer({ program: result.program, provider: result.provider });
      // Commands carried out are already confirmed out loud, so the model's own summary line is skipped.
      const spokenReply = speakReply(
        said.length ? result.reply.filter((block) => block.view !== "say") : result.reply,
        group,
        me,
        clock(),
        seen.before,
      );
      if (said.length) toast(sentences(said), undo);
      return [said.length ? sentences(said) : "", spokenReply].filter(Boolean).join(" ") || "Here's what the board says.";
    }

    if (said.length === 0) {
      const sorry = "Couldn't turn that into anything. Try saying it another way.";
      toast(sorry);
      return sorry;
    }
    toast(sentences(said), undo);
    return sentences(said);
  };

  /**
   * Things the board should show rather than change: a view, a card, the
   * share sheet. A removed card comes with an Undo that puts it back where it was.
   */
  const applyEffects = (effects: BoardEffect[]) => {
    const removed: Array<{ card: Extract<BoardEffect, { type: "removed" }>["card"]; beforeId: string | null }> = [];
    for (const effect of effects) {
      if (effect.type === "view") onView(effect.view);
      else if (effect.type === "focus") onOpen(effect.cardId);
      else if (effect.type === "share") onShare(effect.cardId);
      else if (effect.type === "removed") removed.push({ card: effect.card, beforeId: effect.beforeId });
    }
    if (removed.length === 0) return undefined;
    return {
      label: "Undo",
      run: () =>
        removed.forEach(({ card, beforeId }) => {
          dispatch({ type: "cards.post", cards: [card] });
          dispatch({ type: "card.move", cardId: card.id, beforeId });
        }),
    };
  };

  const submit = async (value: string) => {
    const sentence = value.trim();
    if (!sentence || busy) return;
    setBusy(true);
    try {
      await handle(sentence, false);
      setText("");
    } finally {
      setBusy(false);
    }
  };

  // A voice problem is shown above the bar until it is dismissed, not as a toast: it often needs a settings change.
  const voice = useVoice((sentence) => handle(sentence, true));
  const working = busy || voice.busy;

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-30 ${
        floating ? "" : "bg-gradient-to-t from-paper via-paper/95 to-paper/0 pt-8"
      }`}
    >
      <div className="pointer-events-auto mx-auto max-w-xl px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {voice.active && (
          <div
            className="animate-land mb-2 rounded-2xl border-[1.5px] border-ink bg-ink px-4 py-3 text-white shadow-hard"
            role="status"
            aria-live="polite"
          >
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-white/70">
              {voice.busy ? (
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <AudioLines className="h-4 w-4 animate-pulse text-highlight motion-reduce:animate-none" aria-hidden="true" />
              )}
              {voice.busy ? "On it" : "Listening"}
            </p>
            <p className="mt-1.5 min-h-7 font-display text-xl font-bold leading-snug">
              {voice.hearing || (voice.busy && voice.last ? voice.last.said : "") || (
                <span className="text-white/50">Say what the group needs</span>
              )}
            </p>
            {voice.last && !voice.hearing && !voice.busy && (
              <p className="mt-1 text-sm text-highlight">{voice.last.reply}</p>
            )}
            <p className="mt-2 text-xs text-white/60">
              Anything you can tap, you can say: &ldquo;I&apos;m in&rdquo;, &ldquo;check me in&rdquo;, &ldquo;spin the
              wheel&rdquo;, &ldquo;who hasn&apos;t answered?&rdquo;. Say &ldquo;stop&rdquo; to finish.
            </p>
          </div>
        )}
        {!voice.active && voice.problem && (
          <div
            className="animate-land mb-2 flex items-start gap-3 rounded-2xl border-[1.5px] border-ink bg-white px-4 py-3 text-sm shadow-hard"
            role="alert"
          >
            <MicOff className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
            <p className="flex-1 leading-snug">{voice.problem}</p>
            <button
              type="button"
              onClick={voice.dismissProblem}
              aria-label="Dismiss"
              className="-m-1 rounded-full p-1 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
        {live ? (
          <div
            className="animate-land mb-2 max-h-[46vh] overflow-y-auto rounded-2xl border-[1.5px] border-ink bg-cream p-3 shadow-hard"
            role="status"
            aria-live="polite"
            aria-label={`${BRAND.name} is writing the cards`}
          >
            <p className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-muted">
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              {liveLabel}
              {live.provider && (
                <span className="rounded-full border border-ink/30 bg-white px-1.5 py-0.5 normal-case tracking-normal">
                  {live.provider === "nebius" ? "Nebius" : "OpenUI Gateway"} · OpenUI Lang
                </span>
              )}
            </p>
            <BoardLookup value={lookup}>
              <Renderer library={rollcallLibrary} response={live.program} isStreaming />
            </BoardLookup>
          </div>
        ) : answer ? (
          <div
            className="animate-land mb-2 max-h-[58vh] overflow-y-auto rounded-2xl border-[1.5px] border-ink bg-cream p-3 shadow-hard"
            role="region"
            aria-label="Answer from the board"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted">
                From the live board
                <span className="ml-1.5 rounded-full border border-ink/30 bg-white px-1.5 py-0.5 normal-case tracking-normal">
                  {answer.provider === "nebius"
                    ? "Nebius · OpenUI Lang"
                    : answer.provider === "gateway"
                      ? "OpenUI Gateway · OpenUI Lang"
                      : "OpenUI Lang"}
                </span>
              </p>
              <button
                type="button"
                onClick={() => setAnswer(null)}
                aria-label="Close the answer"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-ink/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <BoardLookup value={lookup}>
              <Renderer
                library={rollcallLibrary}
                response={answer.program}
                isStreaming={false}
                onAction={(event) => onReplyAction(event as { type: string; params?: Record<string, unknown> })}
              />
            </BoardLookup>
          </div>
        ) : voice.active ? null : (
          <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 pb-2">
            <button
              type="button"
              disabled={working}
              onClick={() => setImporting("")}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border-[1.5px] border-ink bg-highlight px-3 py-1.5 text-xs font-bold shadow-[1px_1px_0_#1d1b18] active:translate-x-px active:translate-y-px active:shadow-none"
            >
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              Turn a chat into a board
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => photo.current?.click()}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border-[1.5px] border-ink bg-highlight px-3 py-1.5 text-xs font-bold shadow-[1px_1px_0_#1d1b18] active:translate-x-px active:translate-y-px active:shadow-none"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              Split a bill from a photo
            </button>
            {suggestions(group.currency).map((s) => (
              <button
                key={s}
                type="button"
                disabled={working}
                onClick={() => void submit(s)}
                className="shrink-0 rounded-full border-[1.5px] border-ink bg-white px-3 py-1.5 text-xs font-semibold shadow-[1px_1px_0_#1d1b18] active:translate-x-px active:translate-y-px active:shadow-none"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(text);
          }}
          className={`relative flex items-center gap-1 overflow-hidden rounded-2xl border-[1.5px] border-ink bg-white py-1.5 pl-3 pr-1.5 shadow-hard ${busy ? "animate-pulse-ring" : ""}`}
        >
          {busy && <span className="shimmer pointer-events-none absolute inset-0" />}
          <Sparkles className="relative h-5 w-5 shrink-0 text-cobalt" aria-hidden="true" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              // A pasted group chat is not one sentence: offer to turn it into a board.
              const pasted = e.clipboardData.getData("text");
              if (looksLikeChat(pasted)) {
                e.preventDefault();
                setImporting(pasted);
              }
            }}
            disabled={working}
            maxLength={400}
            enterKeyHint="send"
            autoComplete="off"
            aria-label={`Ask ${BRAND.name}`}
            placeholder={busy ? "Working on it…" : `Ask ${BRAND.name}: "poll for Saturday dinner"`}
            className="relative min-w-0 flex-1 bg-transparent px-1.5 py-2 text-base outline-none placeholder:text-muted/70"
          />
          <input
            ref={photo}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void runReceipt(file);
            }}
          />
          <button
            type="button"
            onClick={() => photo.current?.click()}
            disabled={working || voice.active}
            aria-label="Split a bill from a photo"
            title="Split a bill from a photo"
            className="relative flex h-10 w-10 items-center justify-center rounded-xl text-ink hover:bg-ink/[0.06] disabled:opacity-40"
          >
            <Camera className="h-5 w-5" />
          </button>
          {voice.supported && (
            <button
              type="button"
              onClick={voice.active ? voice.stop : voice.start}
              disabled={busy}
              aria-label={voice.active ? "Stop voice mode" : "Start voice mode"}
              aria-pressed={voice.active}
              className={`relative flex h-10 w-10 items-center justify-center rounded-xl ${
                voice.active ? "bg-danger text-white" : "text-ink hover:bg-ink/[0.06]"
              }`}
            >
              {voice.active ? <Square className="h-4 w-4" fill="currentColor" /> : <Mic className="h-5 w-5" />}
            </button>
          )}
          <button
            type="submit"
            disabled={working || !text.trim()}
            aria-label="Send"
            className="relative flex h-10 w-10 items-center justify-center rounded-xl border-[1.5px] border-ink bg-cobalt text-white disabled:border-transparent disabled:bg-cobalt/40"
          >
            {busy ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <ArrowUp className="h-5 w-5" strokeWidth={2.5} />}
          </button>
        </form>
      </div>
      {importing !== null && <ImportSheet initial={importing} onClose={() => setImporting(null)} onImport={(chat) => void runImport(chat)} />}
    </div>
  );
}
