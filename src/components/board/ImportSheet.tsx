"use client";

import { Flame, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { useGroup } from "@/lib/store";
import type { Group } from "@/lib/types";

/** A short, messy chat in this group's own names, so trying it takes one tap. One line is yours. */
function example(group: Group, me: string): string {
  const others = group.members.filter((m) => m.id !== me).map((m) => m.short);
  const name = (i: number, fallback: string) => others[i] ?? fallback;
  const [a, b, c, d, e] = [name(0, "Sam"), name(1, "Priya"), name(2, "Jordan"), name(3, "Mei"), name(4, "Leo")];
  const you = group.members.find((m) => m.id === me)?.short ?? "Me";
  return [
    `[14/12/26, 6:02 PM] ${b}: ok goa trip is happening!! 🏖️`,
    `[14/12/26, 6:03 PM] ${a}: finally. which weekend tho? 9th or 16th jan`,
    `[14/12/26, 6:05 PM] ${c}: 16th works for me, 9th I have a wedding`,
    `[14/12/26, 6:07 PM] ${e}: 9th pls, 16th is my sister's thing`,
    `[14/12/26, 6:10 PM] ${b}: where do we stay, villa in assagao or the hostel in anjuna`,
    `[14/12/26, 6:11 PM] ${a}: villa obv`,
    `[14/12/26, 6:11 PM] ${d}: villa!!`,
    `[14/12/26, 6:15 PM] ${b}: I already paid the 5000 deposit for the villa btw`,
    `[14/12/26, 6:16 PM] ${e}: who's driving to the airport`,
    `[14/12/26, 6:17 PM] ${a}: I can drive, 3 seats`,
    `[14/12/26, 6:18 PM] ${e}: I'll ride with ${a}`,
    `[14/12/26, 6:20 PM] ${d}: I'll bring the speaker`,
    `[14/12/26, 6:25 PM] ${b}: someone needs to book flights`,
    `[14/12/26, 6:26 PM] ${you}: I'll book the flights tonight`,
  ].join("\n");
}

/**
 * Paste a group chat; Rollcall reads it and drafts the cards it was trying to
 * sort out, with what each person already said attached as a quote. Nothing
 * counts until that person confirms it.
 */
export function ImportSheet({ initial, onClose, onImport }: { initial: string; onClose: () => void; onImport: (chat: string) => void }) {
  const { group, me } = useGroup();
  const [chat, setChat] = useState(initial);
  const ready = chat.trim().length >= 20;

  return (
    <Sheet
      title="Turn a chat into a board"
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary flex-1" disabled={!ready} onClick={() => onImport(chat)}>
            <Flame className="h-4 w-4" aria-hidden="true" />
            Burn it into a board
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed">
        Copy the messages from WhatsApp, Telegram or iMessage and paste them here.
        Rollcall finds what the group was trying to decide and makes the cards, with what each person already said.
      </p>
      <p className="mt-2 rounded-xl bg-highlight/60 px-3 py-2 text-sm leading-relaxed">
        <b>Nobody&apos;s answer is filled in for them.</b> What someone said shows on the card as a quote, and only counts once they tap
        &ldquo;That&apos;s right&rdquo;.
      </p>
      <label className="mt-4 block text-[11px] font-bold uppercase tracking-wider text-muted" htmlFor="chat-paste">
        The chat
      </label>
      <textarea
        id="chat-paste"
        value={chat}
        onChange={(e) => setChat(e.target.value)}
        rows={12}
        maxLength={40_000}
        spellCheck={false}
        placeholder={"[14/12/26, 6:02 PM] Priya: ok goa trip is happening!!\n[14/12/26, 6:03 PM] Sam: which weekend tho?"}
        className="field mt-1 font-mono text-xs leading-relaxed"
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <button type="button" className="text-sm font-semibold text-cobalt underline" onClick={() => setChat(example(group, me))}>
          Try an example
        </button>
        <span className="text-xs text-muted">{chat.length > 16_000 ? "Long chat: the last part is read" : `${chat.length.toLocaleString()} characters`}</span>
      </div>
      <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        The chat is sent to the AI planner (Nebius Token Factory) to read and isn&apos;t saved. Only names in this group are matched; anyone
        else is left out.
      </p>
    </Sheet>
  );
}
