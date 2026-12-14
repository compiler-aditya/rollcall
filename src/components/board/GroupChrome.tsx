"use client";

import { ChevronDown, LayoutDashboard, Plus, RotateCcw, ScrollText, Share2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { CardView } from "@/components/cards/CardView";
import { Sheet } from "@/components/ui/Sheet";
import { AvatarStack } from "@/components/ui/Avatar";
import { Logo } from "@/components/ui/Logo";
import { BRAND } from "@/lib/brand";
import { LiveGroupProvider, NoLiveGroup, useLiveGroup } from "@/lib/live/LiveProvider";
import { savedName, useGroupIdFromLink, useHomeTarget } from "@/lib/live/local";
import { demoGroup } from "@/lib/seed";
import { groupNudge, inviteMessage } from "@/lib/share";
import { GroupContext, GroupProvider, useGroup, WhenReady } from "@/lib/store";
import { GroupSettingsSheet, GroupsSheet, NewGroupSheet } from "./GroupSheets";
import { ShareSheet } from "./ShareSheet";

const BAR_BUTTON =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border-[1.5px] px-2.5 text-sm font-semibold transition-colors duration-150";

function Bar({ children }: { children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 h-14 border-b-[1.5px] border-ink bg-paper">
      <div className="flex h-full items-center gap-2 px-3 sm:gap-3 sm:px-5">
        <Link href="/" aria-label={`${BRAND.name} home`} className="flex h-10 shrink-0 items-center">
          <Logo compact={Boolean(children)} />
        </Link>
        {children}
      </div>
    </header>
  );
}

/** The one bar across the top: the product, the group, and a few actions. */
function AppBar() {
  const { group, me, now, reset, toast, links, online } = useGroup();
  const onLog = usePathname().endsWith("/log");
  const [sheet, setSheet] = useState<"groups" | "new" | "invite" | "settings" | null>(null);
  const close = useCallback(() => setSheet(null), []);
  const count = `${group.members.length} ${group.members.length === 1 ? "member" : "members"}`;

  const bar = (
    <Bar>
      <span aria-hidden="true" className="h-6 w-px shrink-0 bg-ink/20" />
      <button
        type="button"
        onClick={() => setSheet("groups")}
        aria-haspopup="dialog"
        aria-label={`${group.name}. Switch group`}
        className="-ml-1 flex min-w-0 items-center gap-2 rounded-lg py-1 pl-1 pr-1.5 text-left transition-colors duration-150 hover:bg-ink/[0.06]"
      >
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-ink bg-white text-base"
        >
          {group.emoji}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold leading-tight">{group.name}</span>
          <span className="block truncate text-xs leading-tight text-muted">
            {online ? `${count}${group.demo ? " · Demo" : ""}` : "Reconnecting…"}
          </span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
        <span className="mr-1 hidden md:block">
          <AvatarStack members={group.members} size="md" max={6} />
        </span>
        {group.demo ? (
          <button
            type="button"
            onClick={() => {
              reset();
              toast("Demo reset.");
            }}
            aria-label="Reset the demo"
            className={`${BAR_BUTTON} border-transparent hover:bg-ink/[0.06] max-sm:hidden`}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span className="hidden lg:inline">Reset</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setSheet("invite")}
            className={`${BAR_BUTTON} border-ink bg-white shadow-hard-sm hover:bg-highlight`}
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            Share
          </button>
        )}
        <Link
          href={onLog ? links.board : links.log}
          aria-label={onLog ? undefined : "Activity"}
          className={`${BAR_BUTTON} ${onLog ? "border-ink bg-highlight" : "border-transparent hover:bg-ink/[0.06]"}`}
        >
          {onLog ? (
            <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ScrollText className="h-4 w-4" aria-hidden="true" />
          )}
          <span className={onLog ? "" : "hidden sm:inline"}>{onLog ? "Board" : "Activity"}</span>
        </Link>
        {group.demo && (
          <button
            type="button"
            onClick={() => setSheet("new")}
            className={`${BAR_BUTTON} border-ink bg-cobalt text-white shadow-hard-sm hover:brightness-110`}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New group
          </button>
        )}
      </div>
    </Bar>
  );

  // The sheets sit outside the bar: the bar is sticky, and anything inside it
  // would be stacked underneath the board's own floating controls.
  return (
    <>
      {bar}
      {sheet === "groups" && (
        <GroupsSheet onClose={close} onNew={() => setSheet("new")} onSettings={() => setSheet("settings")} />
      )}
      {sheet === "settings" && <GroupSettingsSheet onClose={close} />}
      {sheet === "new" && <NewGroupSheet onClose={close} />}
      {sheet === "invite" && (
        <ShareSheet
          title="Send to the chat"
          onClose={close}
          choices={[
            { id: "invite", label: "Invite", message: inviteMessage(group), path: links.board },
            { id: "nudge", label: "Nudge", message: groupNudge(group, me, now), path: links.board },
          ]}
        />
      )}
    </>
  );
}

export function BoardSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6" aria-busy="true" aria-label="Loading the board">
      <div className="grid gap-4 md:grid-cols-2">
        {[52, 40, 44, 36].map((h, i) => (
          <div key={i} className="paper-card overflow-hidden opacity-60" style={{ height: `${h * 4}px` }}>
            <div className="shimmer h-full w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The front page. A browser that has joined a shared group goes straight to
 * it. Everyone else gets the demo.
 */
function HomeGate({ children }: { children: ReactNode }) {
  const target = useHomeTarget();
  const router = useRouter();
  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);
  return (
    <>
      {target && (
        <div className="fixed inset-0 z-40 bg-paper">
          <Bar />
          <BoardSkeleton />
        </div>
      )}
      {children}
    </>
  );
}

/** Everything around the demo board: the stored group and the top bar. */
export function DemoShell({ children }: { children: ReactNode }) {
  return (
    <HomeGate>
      <GroupProvider seed={demoGroup} storageKey="rollcall:demo:v1">
        <WhenReady fallback={<Bar />}>
          <AppBar />
        </WhenReady>
        {children}
      </GroupProvider>
    </HomeGate>
  );
}

/** Everything around a shared group: the live connection and the top bar. */
export function LiveShell({ children }: { children: ReactNode }) {
  const id = useGroupIdFromLink();
  const inside = (
    <>
      <WhenReady fallback={<Bar />}>
        <AppBar />
      </WhenReady>
      {children}
    </>
  );
  if (!id) return <NoLiveGroup phase={id === undefined ? "connecting" : "missing"}>{inside}</NoLiveGroup>;
  return (
    <LiveGroupProvider key={id} id={id}>
      {inside}
    </LiveGroupProvider>
  );
}

function JoinScreen({ name, emoji, members }: { name: string; emoji: string; members: number }) {
  const live = useLiveGroup();
  const [you, setYou] = useState(savedName);
  const yourName = you.trim();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (yourName) live?.join(yourName);
  };

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="paper-card w-full max-w-sm p-6">
        <span
          aria-hidden="true"
          className="flex h-12 w-12 items-center justify-center rounded-xl border-[1.5px] border-ink bg-white text-2xl"
        >
          {emoji}
        </span>
        <h1 className="mt-4 font-display text-3xl font-extrabold leading-tight tracking-tight">Join {name}</h1>
        <p className="mt-1 text-sm text-muted">
          {members === 0 ? "You're the first one here." : `${members} ${members === 1 ? "person is" : "people are"} in.`}{" "}
          No account needed.
        </p>
        <label htmlFor="join-name" className="mb-1 mt-5 block text-sm font-bold">
          Your name
        </label>
        <input
          id="join-name"
          className="field"
          value={you}
          onChange={(e) => setYou(e.target.value)}
          maxLength={40}
          placeholder="Sam"
          autoComplete="given-name"
          autoFocus
        />
        <button type="submit" className="btn btn-primary btn-lg mt-4 w-full" disabled={!yourName}>
          Join group
        </button>
      </form>
    </main>
  );
}

/** The `?card=` in the address, which a shared card link carries. */
function useCardParam(): string | null {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener("popstate", notify);
      return () => window.removeEventListener("popstate", notify);
    },
    () => new URLSearchParams(window.location.search).get("card"),
    () => null,
  );
}

/** Asks a visitor's name at the moment they need one, and not before. */
function NamePrompt({ onClose }: { onClose: () => void }) {
  const live = useLiveGroup();
  const [you, setYou] = useState(savedName);
  const yourName = you.trim();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (yourName) live?.join(yourName);
  };

  return (
    <Sheet
      title="What's your name?"
      onClose={onClose}
      footer={
        <button type="submit" form="name-prompt" className="btn btn-primary btn-lg w-full" disabled={!yourName}>
          Continue
        </button>
      }
    >
      <form id="name-prompt" onSubmit={submit}>
        <label htmlFor="prompt-name" className="mb-1 block text-sm font-bold">
          Your name
        </label>
        <input
          id="prompt-name"
          className="field"
          value={you}
          onChange={(e) => setYou(e.target.value)}
          maxLength={40}
          placeholder="Sam"
          autoComplete="given-name"
          autoFocus
        />
        <p className="mt-2 text-sm text-muted">So the group knows whose answer it is. No account, no password.</p>
      </form>
    </Sheet>
  );
}

/**
 * Where a shared card link lands for someone who isn't in the group yet: the
 * one card, ready to answer. Their name is asked when they answer, and then
 * they are in.
 */
function CardLanding({ cardId }: { cardId: string }) {
  const live = useLiveGroup();
  const [wantsBoard, setWantsBoard] = useState(false);
  const guest = live?.guest;
  const card = guest?.group.cards.find((c) => c.id === cardId);
  if (!live || !guest || !card || !live.preview) return null;
  const { name, emoji, members } = live.preview;

  return (
    <GroupContext.Provider value={guest}>
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-10 pt-6">
        <p className="mb-4 flex items-center gap-2 text-sm">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-ink bg-white text-base"
          >
            {emoji}
          </span>
          <span className="min-w-0 truncate">
            <b>{name}</b>
            <span className="text-muted">
              {" "}
              · {members} {members === 1 ? "person" : "people"}
            </span>
          </span>
        </p>
        <div className="pt-3">
          <CardView card={card} bare />
        </div>
        <p className="mt-3 text-sm text-muted">Answer right here. You&apos;ll only be asked your name.</p>
        <button type="button" className="btn btn-ghost mt-5 w-full" onClick={() => setWantsBoard(true)}>
          See the whole board
        </button>
      </main>
      {(live.asking || wantsBoard) && (
        <NamePrompt
          onClose={() => {
            live.cancel();
            setWantsBoard(false);
          }}
        />
      )}
    </GroupContext.Provider>
  );
}

/** What a shared group's page shows until its board is ready. */
export function LiveFallback() {
  const live = useLiveGroup();
  const cardId = useCardParam();

  if (live?.phase === "missing") {
    return (
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="paper-card w-full max-w-sm p-6">
          <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight">No group here</h1>
          <p className="mt-2 text-sm text-muted">
            This link doesn&apos;t open a group. Check it was copied in full, or ask for it again.
          </p>
          <Link href="/" className="btn btn-primary btn-lg mt-5 w-full">
            Go to the board
          </Link>
        </div>
      </main>
    );
  }
  if (live?.phase === "unreachable") {
    return (
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="paper-card w-full max-w-sm p-6" role="status">
          <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight">Can&apos;t reach the group</h1>
          <p className="mt-2 text-sm text-muted">Still trying. Check your connection, and it opens as soon as it&apos;s back.</p>
        </div>
      </main>
    );
  }
  if (live?.phase === "joining" && live.preview) {
    // A link to one card opens that card. A link to the group asks for a name first.
    const linked = cardId && live.guest?.group.cards.some((c) => c.id === cardId);
    return linked ? <CardLanding cardId={cardId} /> : <JoinScreen {...live.preview} />;
  }
  return <BoardSkeleton />;
}
