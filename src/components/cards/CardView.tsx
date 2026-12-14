"use client";

import type { Card } from "@/lib/types";
import { CardShell } from "./CardShell";
import { PollBody, WheelBody, WhenBody } from "./decide";
import { ChipinBody, LinkBody, PlaceBody, RidesBody } from "./extras";
import { BringBody, CountdownBody, ItineraryBody, RsvpBody, SplitBody, TodosBody } from "./plan";
import { CheckinBody, NoteBody, PhotosBody, QuestionBody } from "./touch";
import { BillBody } from "./bill";

function Body({ card }: { card: Card }) {
  switch (card.kind) {
    case "poll":
      return <PollBody card={card} />;
    case "when":
      return <WhenBody card={card} />;
    case "wheel":
      return <WheelBody card={card} />;
    case "rsvp":
      return <RsvpBody card={card} />;
    case "countdown":
      return <CountdownBody card={card} />;
    case "bring":
      return <BringBody card={card} />;
    case "todos":
      return <TodosBody card={card} />;
    case "itinerary":
      return <ItineraryBody card={card} />;
    case "split":
      return <SplitBody card={card} />;
    case "note":
      return <NoteBody card={card} />;
    case "question":
      return <QuestionBody card={card} />;
    case "checkin":
      return <CheckinBody card={card} />;
    case "photos":
      return <PhotosBody card={card} />;
    case "place":
      return <PlaceBody card={card} />;
    case "link":
      return <LinkBody card={card} />;
    case "rides":
      return <RidesBody card={card} />;
    case "chipin":
      return <ChipinBody card={card} />;
    case "bill":
      return <BillBody card={card} />;
  }
}

/** Draws any card. `bare` drops the menu and the "needs you" flag, `pin={false}` drops only pinning. */
export function CardView({
  card,
  onOpen,
  onEdit,
  onShare,
  onStyle,
  bare,
  pin,
}: {
  card: Card;
  onOpen?: () => void;
  /** Adds "Edit" to the card's menu. */
  onEdit?: () => void;
  /** Adds "Send to the chat" to the card's menu. */
  onShare?: () => void;
  /** Adds "Colour and stickers" to the card's menu. */
  onStyle?: () => void;
  bare?: boolean;
  pin?: boolean;
}) {
  return (
    <CardShell card={card} onOpen={onOpen} onEdit={onEdit} onShare={onShare} onStyle={onStyle} bare={bare} pin={pin}>
      <Body card={card} />
    </CardShell>
  );
}
