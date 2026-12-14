"use client";

import { Maximize2, Palette, Pencil, Pin, Share2, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { KIND } from "@/lib/kinds";
import { cardColor } from "@/lib/look";
import { canEdit, isDone, MAX_PINNED, needsYou } from "@/lib/selectors";
import { useGroup } from "@/lib/store";
import type { Card } from "@/lib/types";
import { CardMenu, type MenuItem } from "./CardMenu";
import { FromChat } from "./FromChat";

/** Stickers sit a little crooked, the way a real one lands. */
const STICKER_TILT = ["-9deg", "7deg", "-4deg"];

/** The frame every card shares: colour, stickers, kind stamp, plan name, title and the card's menu. */
export function CardShell({
  card,
  children,
  onOpen,
  onEdit,
  onShare,
  onStyle,
  bare = false,
  pin = true,
}: {
  card: Card;
  children: ReactNode;
  /** Opens the card on its own, large. */
  onOpen?: () => void;
  /** Opens the editor. */
  onEdit?: () => void;
  /** Opens "send this to the chat". */
  onShare?: () => void;
  /** Opens colour and stickers. */
  onStyle?: () => void;
  /** Just the card: no menu and no "needs you" flag (inside a sheet). */
  bare?: boolean;
  /** Offer pinning. The board turns it off, since cards are arranged by hand there. */
  pin?: boolean;
}) {
  const { group, me, now, dispatch, toast } = useGroup();
  const info = KIND[card.kind];
  const Icon = info.icon;
  const done = isDone(card, now);
  const needs = !bare && needsYou(card, me, now);
  const pinFull = !card.pinned && group.cards.filter((c) => c.pinned).length >= MAX_PINNED;
  const stickers = card.stickers ?? [];

  // Everything you can do to a card, one press away. Nothing here needs a mouse to hover.
  const items: MenuItem[] = [];
  if (!bare) {
    if (onOpen) items.push({ id: "focus", label: "Focus on this card", icon: Maximize2, run: onOpen });
    if (onEdit && canEdit(card)) items.push({ id: "edit", label: "Edit", icon: Pencil, run: onEdit });
    if (onStyle) items.push({ id: "style", label: "Colour and stickers", icon: Palette, run: onStyle });
    if (onShare) items.push({ id: "share", label: "Send to the chat", icon: Share2, run: onShare });
    if (pin) {
      items.push({
        id: "pin",
        label: card.pinned ? "Unpin" : "Pin to the top",
        icon: Pin,
        run: () => {
          if (pinFull) return toast(`Only ${MAX_PINNED} cards can be pinned. Unpin one first.`);
          dispatch({ type: "card.pin", cardId: card.id, pinned: !card.pinned });
        },
      });
    }
    items.push({
      id: "remove",
      label: "Remove",
      icon: Trash2,
      danger: true,
      confirm: "Tap again: removes it for everyone",
      run: () => {
        dispatch({ type: "card.remove", cardId: card.id });
        toast("Card removed.");
      },
    });
  }

  return (
    <article
      id={bare ? undefined : `card-${card.id}`}
      className="paper-card animate-land relative scroll-mt-28 p-4"
      style={{ backgroundColor: cardColor(card, group.look, group.cards).hex }}
    >
      {stickers.length > 0 && (
        <span className="pointer-events-none absolute -left-2 -top-4 flex" aria-hidden="true">
          {stickers.map((sticker, i) => (
            <span key={sticker} className="sticker" style={{ rotate: STICKER_TILT[i % STICKER_TILT.length] }}>
              {sticker}
            </span>
          ))}
        </span>
      )}
      {needs && (
        <span className="stamp absolute -top-2.5 right-3 bg-highlight shadow-[1px_1px_0_#1d1b18]">
          Needs you
        </span>
      )}
      <header data-drag-handle className="flex min-h-8 items-center gap-2">
        <span className="stamp bg-white/70">
          <Icon className="h-3 w-3" strokeWidth={2.5} />
          {info.stamp}
        </span>
        {card.plan && <span className="min-w-0 truncate text-xs text-ink/70">Plan · {card.plan}</span>}
        <span className="-mr-1.5 ml-auto flex shrink-0 items-center gap-0.5">
          {done && <span className="stamp mr-1 border-done bg-white/70 text-done">Done</span>}
          {card.pinned && !bare && <Pin className="mr-1 h-3.5 w-3.5 text-cobalt" fill="currentColor" aria-label="Pinned" />}
          {!bare && onOpen && (
            <button
              type="button"
              aria-label={`Focus on ${card.title}`}
              title="Focus"
              onClick={onOpen}
              className="grid h-8 w-8 place-items-center rounded-lg text-ink/70 transition-colors duration-150 hover:bg-ink/10 hover:text-ink"
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {items.length > 0 && <CardMenu label={`More for ${card.title}`} items={items} />}
        </span>
      </header>
      <h3 className="mt-2 font-display text-xl font-bold leading-tight">
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            className="text-left decoration-2 underline-offset-4 hover:underline"
          >
            {card.title}
          </button>
        ) : (
          card.title
        )}
      </h3>
      <div className="mt-3">{children}</div>
      <FromChat card={card} />
    </article>
  );
}

/** A small text input with an "Add" button, used by lists. */
export function AddLine({
  placeholder,
  onAdd,
  label = "Add",
}: {
  placeholder: string;
  onAdd: (text: string) => void;
  label?: string;
}) {
  return (
    <form
      className="mt-2 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const input = e.currentTarget.elements.namedItem("text") as HTMLInputElement;
        const text = input.value.trim();
        if (!text) return;
        onAdd(text);
        input.value = "";
      }}
    >
      <input name="text" className="field !py-1.5" placeholder={placeholder} maxLength={80} autoComplete="off" />
      <button type="submit" className="btn btn-ghost shrink-0">
        {label}
      </button>
    </form>
  );
}
