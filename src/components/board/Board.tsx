"use client";

import { ClipboardList, History, LayoutGrid, List, Palette, Plus } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { CardView } from "@/components/cards/CardView";
import { BRAND } from "@/lib/brand";
import { boardSurface } from "@/lib/look";
import { blankDraft } from "@/lib/planner/materialize";
import type { PlanDraft } from "@/lib/planner/schema";
import { MAX_PINNED, needsYou, sections } from "@/lib/selectors";
import { cardMessage } from "@/lib/share";
import { SeenProvider, useSeen } from "@/lib/seen";
import { useGroup } from "@/lib/store";
import type { Card } from "@/lib/types";
import { Composer, type DraftOrigin } from "./Composer";
import { DraftSheet, EditCardSheet } from "./DraftSheet";
import { Grid } from "./Grid";
import { BoardLookSheet, CardLookSheet } from "./LookSheets";
import { PlanView } from "./PlanView";
import { ShareSheet } from "./ShareSheet";
import { AddMenu, CardDetailSheet } from "./Sheets";

/** What the catch-up banner asks the composer to show: no model call needed. */
const CATCH_UP = "root = Plan(null, [], [], [c])\nc = CatchUp()";

type DraftState = {
  plan: PlanDraft;
  source: "ai" | "rules" | "manual";
  /** Made from a pasted chat or a photo of a bill. */
  origin?: DraftOrigin;
  /** The plan as OpenUI Lang, as the planner wrote it. */
  program?: string;
  /** Which service wrote it, when a model did. */
  provider?: string;
};
type View = "board" | "list" | "plan";

const VIEW_KEY = "rollcall:view";
/** On a phone the list, sorted by what needs you, reads better than a one-column board. */
const WIDE = "(min-width: 768px)";

function useWide(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

function Section({
  title,
  note,
  highlight,
  rule,
  cards,
  onOpen,
  onEdit,
  onShare,
  onStyle,
}: {
  title: string;
  note?: string;
  highlight?: boolean;
  rule?: boolean;
  cards: Card[];
  onOpen: (id: string) => void;
  onEdit: (id: string) => void;
  onShare: (id: string) => void;
  onStyle: (id: string) => void;
}) {
  if (cards.length === 0) return null;
  return (
    <section className="mb-8">
      <div className="mb-5 flex items-baseline gap-2">
        <h2 className="font-display text-lg font-bold">
          <span className={highlight ? "hl" : ""}>{title}</span>
        </h2>
        {note && <span className="text-xs text-muted">{note}</span>}
        {rule && <span className="dotted-rule flex-1 self-center opacity-50" />}
      </div>
      <div className="grid grid-cols-1 items-start gap-x-4 gap-y-6 md:grid-cols-2">
        {cards.map((card) => (
          <CardView
            key={card.id}
            card={card}
            onOpen={() => onOpen(card.id)}
            onEdit={() => onEdit(card.id)}
            onShare={() => onShare(card.id)}
            onStyle={() => onStyle(card.id)}
          />
        ))}
      </div>
    </section>
  );
}

function setCardParam(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("card", id);
  else url.searchParams.delete("card");
  window.history.replaceState(null, "", url);
}

const TOOL =
  "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold transition-colors duration-150";

/** The board, with a memory of how you last saw it (for "what did I miss?"). */
export function Board() {
  const { group, me, now } = useGroup();
  return (
    <SeenProvider key={group.id} group={group} me={me} now={now}>
      <BoardInner />
    </SeenProvider>
  );
}

function BoardInner() {
  const { group, me, now, links } = useGroup();
  const seen = useSeen();
  const [replyRequest, setReplyRequest] = useState<{ key: number; program: string } | null>(null);
  const wide = useWide();
  const [chosen, setChosen] = useState<View>(() => {
    const saved = window.localStorage.getItem(VIEW_KEY);
    return saved === "list" || saved === "plan" ? saved : "board";
  });
  // A phone has no room for columns, so its "board" is the list.
  const view: View = !wide && chosen === "board" ? "list" : chosen;
  const [openId, setOpenId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [shareId, setShareId] = useState<string | null>(null);
  const [styleId, setStyleId] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<DraftState | null>(null);

  // Deep link: ?card=<id> opens that card (used by the log's "open card").
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("card");
    if (!id) return;
    const timer = setTimeout(() => {
      setOpenId(id);
      document.getElementById(`card-${id}`)?.scrollIntoView({ block: "center" });
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const open = useCallback((id: string | null) => {
    setOpenId(id);
    setCardParam(id);
  }, []);
  const edit = useCallback((id: string) => setEditId(id), []);
  const share = useCallback((id: string) => setShareId(id), []);
  const style = useCallback((id: string) => setStyleId(id), []);
  const closeStyle = useCallback(() => setStyleId(null), []);
  const closeLook = useCallback(() => setLooking(false), []);
  const closeShare = useCallback(() => setShareId(null), []);
  const closeDetail = useCallback(() => open(null), [open]);
  const closeEdit = useCallback(() => setEditId(null), []);
  const closeDraft = useCallback(() => setDraft(null), []);
  const closeAdding = useCallback(() => setAdding(false), []);

  // The list has no automatic "bring the new card into view", so do it here.
  const reveal = useCallback(
    (cardId: string) => {
      if (view !== "list") return;
      setTimeout(
        () => document.getElementById(`card-${cardId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }),
        60,
      );
    },
    [view],
  );

  const choose = (next: View) => {
    setChosen(next);
    window.localStorage.setItem(VIEW_KEY, next);
  };

  const s = sections(group.cards, me, now);
  const openCard = openId ? group.cards.find((c) => c.id === openId) : undefined;
  const editCard = editId ? group.cards.find((c) => c.id === editId) : undefined;
  const shareCard = shareId ? group.cards.find((c) => c.id === shareId) : undefined;
  const styleCard = styleId ? group.cards.find((c) => c.id === styleId) : undefined;
  const surface = boardSurface(group.look);
  const waiting = group.cards.filter((c) => needsYou(c, me, now)).length;

  const toolbar = (
    <div className="pointer-events-none sticky top-[4.25rem] z-10 mb-3 flex items-center justify-end gap-2">
      {!seen.dismissed && seen.changes.length > 0 && (
        <button
          type="button"
          onClick={() => {
            setReplyRequest((r) => ({ key: (r?.key ?? 0) + 1, program: CATCH_UP }));
            seen.dismiss();
          }}
          className="animate-land pointer-events-auto mr-auto inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-ink bg-white px-2.5 py-1.5 text-sm font-semibold shadow-hard-sm hover:bg-highlight"
        >
          <History className="h-4 w-4 text-cobalt" aria-hidden="true" />
          {seen.changes.length} {seen.changes.length === 1 ? "thing" : "things"} since you were here
          <span className="text-cobalt">· Catch me up</span>
        </button>
      )}
      {waiting > 0 && (
        <span className="pointer-events-auto hidden rounded-lg border-[1.5px] border-ink bg-highlight px-2.5 py-1.5 text-sm font-semibold sm:inline">
          {waiting} need you
        </span>
      )}
      <div className="pointer-events-auto flex rounded-xl border-[1.5px] border-ink bg-white p-1 shadow-hard-sm">
        <button
          type="button"
          onClick={() => setAdding(true)}
          aria-haspopup="dialog"
          aria-expanded={adding}
          className={`${TOOL} hover:bg-ink/[0.06]`}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add card
        </button>
        <span className="mx-1 w-px self-stretch bg-ink/20" aria-hidden="true" />
        {(
          [
            ["board", "Board", LayoutGrid],
            ["list", "List", List],
            ["plan", "Plan", ClipboardList],
          ] as const
        )
          .filter(([value]) => wide || value !== "board")
          .map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => choose(value)}
                className={`${TOOL} ${view === value ? "bg-ink text-white" : "hover:bg-ink/[0.06]"}`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            ))}
        <span className="mx-1 w-px self-stretch bg-ink/20" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setLooking(true)}
          aria-label="Board look"
          title="Board look"
          aria-haspopup="dialog"
          className={`${TOOL} hover:bg-ink/[0.06]`}
        >
          <Palette className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  const empty = (
    <div className="paper-card mx-auto mt-10 max-w-md p-6 text-center">
      <p className="font-display text-2xl font-bold">A clean slate.</p>
      <p className="mt-1 text-sm text-muted">
        Say what your group needs in the bar below and {BRAND.name} makes the cards.
      </p>
    </div>
  );

  return (
    <>
      {view === "board" ? (
        // Clipped sideways: a card sliding to a new column, or being dragged past
        // the edge, must never make the page scroll sideways, even for a moment.
        <main className="min-h-[calc(100dvh-3.5rem)] flex-1 overflow-x-clip px-4 pb-48 pt-3 sm:px-6" style={surface}>
          {toolbar}
          {group.cards.length === 0 ? empty : <Grid onOpen={open} onEdit={edit} onShare={share} onStyle={style} />}
        </main>
      ) : view === "plan" ? (
        <main className="min-h-[calc(100dvh-3.5rem)] flex-1 px-4 pb-48 pt-3 sm:px-6" style={surface}>
          {toolbar}
          <PlanView onOpen={open} />
        </main>
      ) : (
        <div className="flex min-h-[calc(100dvh-3.5rem)] flex-1 flex-col" style={surface}>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-48 pt-3">
          {toolbar}
          {group.cards.length === 0 && empty}
          <Section
            title="Pinned"
            note={`${s.pinned.length} of ${MAX_PINNED}, for everyone`}
            cards={s.pinned}
            onOpen={open}
            onEdit={edit}
            onShare={share}
            onStyle={style}
          />
          <Section
            title="Needs you"
            highlight
            note={`${s.needsYou.length} waiting on your answer`}
            cards={s.needsYou}
            onOpen={open}
            onEdit={edit}
            onShare={share}
            onStyle={style}
          />
          {group.cards.length > 0 && s.needsYou.length === 0 && (
            <p className="mb-8 rounded-xl border-[1.5px] border-dashed border-ink/40 px-4 py-3 text-sm text-muted">
              <b className="text-ink">You&apos;re all caught up.</b> Nothing is waiting on your answer.
            </p>
          )}
          <Section title="On the board" cards={s.board} onOpen={open} onEdit={edit} onShare={share} onStyle={style} />
          <Section title="Done" rule cards={s.done} onOpen={open} onEdit={edit} onShare={share} onStyle={style} />
        </main>
        </div>
      )}

      <Composer
        onDraft={setDraft}
        onPosted={reveal}
        onView={choose}
        onOpen={(id) => {
          // Close anything in the way, then open the card the way a tap on it would.
          setShareId(null);
          setStyleId(null);
          setEditId(null);
          open(id);
        }}
        onShare={(id) => {
          setStyleId(null);
          setEditId(null);
          share(id);
        }}
        replyRequest={replyRequest}
        floating={view === "board"}
      />

      {openCard && !editCard && !shareCard && !styleCard && (
        <CardDetailSheet
          card={openCard}
          onClose={closeDetail}
          onEdit={() => setEditId(openCard.id)}
          onShare={() => setShareId(openCard.id)}
          onStyle={() => setStyleId(openCard.id)}
        />
      )}
      {styleCard && <CardLookSheet card={styleCard} onClose={closeStyle} />}
      {looking && <BoardLookSheet onClose={closeLook} />}
      {shareCard && (
        <ShareSheet
          title="Send to the chat"
          onClose={closeShare}
          choices={[
            { id: "card", label: "Card", message: cardMessage(shareCard, group, me, now), path: links.card(shareCard.id) },
          ]}
        />
      )}
      {editCard && <EditCardSheet card={editCard} onClose={closeEdit} />}
      {adding && (
        <AddMenu
          onClose={closeAdding}
          onPick={(kind) => {
            setAdding(false);
            setDraft({ plan: { plan: null, cards: [blankDraft(kind, Date.now())] }, source: "manual" });
          }}
        />
      )}
      {draft && (
        <DraftSheet
          initial={draft.plan}
          source={draft.source}
          provider={draft.provider}
          origin={draft.origin}
          onClose={closeDraft}
          onPosted={(firstId) => {
            setDraft(null);
            reveal(firstId);
          }}
        />
      )}
    </>
  );
}
