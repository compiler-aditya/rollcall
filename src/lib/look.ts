import type { Card, CardKind } from "./types";

/**
 * How a board looks: the colour of each card, the stickers on it, and the
 * surface the cards sit on. Everything here is a small fixed catalogue, so a
 * group can make the board its own without anyone being able to put something
 * unreadable, or unsafe, on everyone's screen.
 */

export interface Swatch {
  id: string;
  name: string;
  hex: string;
}

/** Paper colours a card can be. All of them keep ink and grey text readable. */
export const CARD_COLORS: Swatch[] = [
  { id: "white", name: "White", hex: "#ffffff" },
  { id: "butter", name: "Butter", hex: "#fff3b8" },
  { id: "peach", name: "Peach", hex: "#ffe2cf" },
  { id: "rose", name: "Rose", hex: "#ffdde6" },
  { id: "lilac", name: "Lilac", hex: "#eae2ff" },
  { id: "sky", name: "Sky", hex: "#dde8ff" },
  { id: "mint", name: "Mint", hex: "#d8f3e2" },
  { id: "sand", name: "Sand", hex: "#f2e8d5" },
];

const COLOR = new Map(CARD_COLORS.map((c) => [c.id, c]));
export const isCardColor = (value: unknown): value is string => typeof value === "string" && COLOR.has(value);

/** The colour a card of each kind gets until someone picks another. */
export const KIND_COLOR: Record<CardKind, string> = {
  poll: "butter",
  when: "sky",
  wheel: "lilac",
  rsvp: "mint",
  countdown: "rose",
  bring: "peach",
  todos: "sand",
  itinerary: "sky",
  split: "mint",
  chipin: "butter",
  bill: "peach",
  rides: "lilac",
  place: "peach",
  note: "sand",
  link: "sky",
  question: "rose",
  checkin: "mint",
  photos: "white",
};

export interface StickerSet {
  name: string;
  stickers: string[];
}

/** Stickers are emoji, so they need no downloads and look at home on every phone. */
export const STICKER_SETS: StickerSet[] = [
  { name: "Trips", stickers: ["✈️", "🏖️", "⛺", "🗺️", "🚗", "🧳", "🏔️", "🛶"] },
  { name: "Food", stickers: ["🍕", "🍜", "🌮", "🍰", "🍻", "☕", "🍿", "🥂"] },
  { name: "Fun", stickers: ["🎉", "🎂", "🎬", "🎵", "🎮", "⚽", "🏆", "🎁"] },
  { name: "Mood", stickers: ["❤️", "⭐", "🔥", "👀", "✅", "💸", "📌", "😂"] },
];

const STICKERS = new Set(STICKER_SETS.flatMap((s) => s.stickers));
export const isSticker = (value: unknown): value is string => typeof value === "string" && STICKERS.has(value);
export const MAX_STICKERS = 3;

/** Known stickers only, no repeats, at most three. */
export function cleanStickers(list: readonly unknown[]): string[] {
  return [...new Set(list.filter(isSticker))].slice(0, MAX_STICKERS);
}

export interface Preset {
  id: string;
  name: string;
  color: string;
  sticker: string;
}

/** One tap dresses a card for what it's about. */
export const PRESETS: Preset[] = [
  { id: "trip", name: "Trip", color: "sky", sticker: "✈️" },
  { id: "food", name: "Food", color: "peach", sticker: "🍕" },
  { id: "party", name: "Party", color: "rose", sticker: "🎉" },
  { id: "money", name: "Money", color: "mint", sticker: "💸" },
  { id: "game", name: "Game", color: "lilac", sticker: "🎮" },
  { id: "movie", name: "Movie", color: "butter", sticker: "🍿" },
];

/** What the cards sit on. */
export const BOARD_COLORS: Swatch[] = [
  { id: "paper", name: "Paper", hex: "#fbf6ec" },
  { id: "butter", name: "Butter", hex: "#fff5d1" },
  { id: "blush", name: "Blush", hex: "#fdeceb" },
  { id: "lilac", name: "Lilac", hex: "#efeaff" },
  { id: "sky", name: "Sky", hex: "#e6eeff" },
  { id: "mint", name: "Mint", hex: "#e4f5ea" },
  { id: "sand", name: "Sand", hex: "#ece3d0" },
];

const BOARD = new Map(BOARD_COLORS.map((c) => [c.id, c]));

export const PATTERNS = [
  { id: "dots", name: "Dots" },
  { id: "grid", name: "Grid" },
  { id: "lines", name: "Lines" },
  { id: "plain", name: "Plain" },
] as const;
export type Pattern = (typeof PATTERNS)[number]["id"];

/** How cards get a colour when nobody chose one. */
export const COLOR_MODES = [
  { id: "kind", name: "By kind", hint: "Polls one colour, lists another" },
  { id: "plan", name: "By plan", hint: "Everything for one plan matches" },
  { id: "plain", name: "All white", hint: "Only cards you colour yourself" },
] as const;
export type ColorMode = (typeof COLOR_MODES)[number]["id"];

export interface BoardLook {
  /** A BOARD_COLORS id. */
  bg?: string;
  pattern?: Pattern;
  cards?: ColorMode;
}

export const DEFAULT_LOOK: Required<BoardLook> = { bg: "paper", pattern: "dots", cards: "kind" };

/** Keep only what is in the catalogue. Unknown values fall back to the default. */
export function cleanLook(look: unknown): Required<BoardLook> {
  const raw = (look ?? {}) as Record<string, unknown>;
  return {
    bg: typeof raw.bg === "string" && BOARD.has(raw.bg) ? raw.bg : DEFAULT_LOOK.bg,
    pattern: PATTERNS.some((p) => p.id === raw.pattern) ? (raw.pattern as Pattern) : DEFAULT_LOOK.pattern,
    cards: COLOR_MODES.some((m) => m.id === raw.cards) ? (raw.cards as ColorMode) : DEFAULT_LOOK.cards,
  };
}

export const sameLook = (a: BoardLook | undefined, b: BoardLook | undefined): boolean => {
  const x = cleanLook(a);
  const y = cleanLook(b);
  return x.bg === y.bg && x.pattern === y.pattern && x.cards === y.cards;
};

/** The colours plans take turns with, ordered so neighbours look different. */
const PLAN_COLORS = ["sky", "peach", "mint", "rose", "butter", "lilac", "sand"];
const planOrders = new WeakMap<readonly Card[], Map<string, number>>();

/**
 * Each plan's place in line: the plan whose first card is oldest comes first.
 * That only changes when a plan's first card goes, so colours stay put, and
 * every screen works out the same answer.
 */
function planOrder(cards: readonly Card[]): Map<string, number> {
  const known = planOrders.get(cards);
  if (known) return known;
  const first = new Map<string, number>();
  for (const card of cards) {
    if (!card.plan) continue;
    const at = first.get(card.plan);
    if (at === undefined || card.createdAt < at) first.set(card.plan, card.createdAt);
  }
  const order = new Map(
    [...first.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([name], i) => [name, i]),
  );
  planOrders.set(cards, order);
  return order;
}

/**
 * The colour a card is drawn in: the one someone chose, or the board's default
 * for it. `cards` is the whole board, needed when cards are coloured by plan.
 */
export function cardColor(
  card: Pick<Card, "color" | "kind" | "plan">,
  look?: BoardLook,
  cards: readonly Card[] = [],
): Swatch {
  if (isCardColor(card.color)) return COLOR.get(card.color)!;
  const mode = cleanLook(look).cards;
  if (mode === "plain") return COLOR.get("white")!;
  if (mode === "kind") return COLOR.get(KIND_COLOR[card.kind])!;
  const place = card.plan ? planOrder(cards).get(card.plan) : undefined;
  return COLOR.get(place === undefined ? "white" : PLAN_COLORS[place % PLAN_COLORS.length])!;
}

const INK = "29, 27, 24";

/** CSS for the surface behind the cards. */
export function boardSurface(look?: BoardLook): {
  backgroundColor: string;
  backgroundImage?: string;
  backgroundSize?: string;
} {
  const { bg, pattern } = cleanLook(look);
  const backgroundColor = BOARD.get(bg)!.hex;
  switch (pattern) {
    case "dots":
      return {
        backgroundColor,
        backgroundImage: `radial-gradient(rgba(${INK}, 0.11) 1px, transparent 1px)`,
        backgroundSize: "22px 22px",
      };
    case "grid":
      return {
        backgroundColor,
        backgroundImage: `linear-gradient(rgba(${INK}, 0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(${INK}, 0.06) 1px, transparent 1px)`,
        backgroundSize: "26px 26px",
      };
    case "lines":
      return {
        backgroundColor,
        backgroundImage: `linear-gradient(rgba(${INK}, 0.08) 1px, transparent 1px)`,
        backgroundSize: "100% 30px",
      };
    default:
      return { backgroundColor };
  }
}

/** Contrast between two colours, from 1 (none) to 21 (black on white). Used by the tests. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, bl] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
