"use client";

import { BellRing, Mail, Newspaper, Zap } from "lucide-react";
import Link from "next/link";
import { logStats } from "@/lib/automations";
import { BRAND } from "@/lib/brand";
import { useGroup } from "@/lib/store";
import { ago } from "@/lib/time";

function Stat({ icon: Icon, value, label }: { icon: typeof Zap; value: number; label: string }) {
  return (
    <div className="paper-card p-3 sm:p-4">
      <Icon className="h-5 w-5 text-cobalt" />
      <p className="mt-1 font-display text-4xl font-extrabold leading-none tabular-nums sm:text-5xl">{value}</p>
      <p className="mt-1 text-xs text-muted sm:text-sm">{label}</p>
    </div>
  );
}

/** "What Rollcall did": the automations' record, plus buttons to run them now. */
export function LogView() {
  const { group, now, runChase, runRecap, toast, links } = useGroup();
  const stats = logStats(group.log, now);
  // A shared group has no email yet, so it only gets what happens on the board.
  const shared = !group.demo;

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-16 pt-6">
      <p className="text-sm text-muted">The last 7 days</p>
      <h1 className="font-display text-4xl font-extrabold tracking-tight">What {BRAND.name} did</h1>
      {shared ? (
        <p className="mt-2 text-muted">
          {BRAND.name} closes each poll for {group.name} at its deadline and posts the result here. Email nudges and
          reminders are not switched on yet.
        </p>
      ) : (
        <>
          <p className="mt-2 text-muted">
            Every nudge, closed poll, reminder, and recap {BRAND.name} handled for {group.name}, so nobody had to be
            the group chat admin.
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2.5 sm:gap-3">
            <Stat icon={BellRing} value={stats.nudges} label="nudges sent" />
            <Stat icon={Zap} value={stats.closed} label="polls closed" />
            <Stat icon={Mail} value={stats.reminders} label="reminders sent" />
          </div>

          <p className="mt-4 text-sm">
            <b className="hl">
              {stats.emails} {stats.emails === 1 ? "email" : "emails"}
            </b>{" "}
            went out this week that nobody had to write.
            <span className="text-muted"> This is a demo, so none were really sent.</span>
          </p>

          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => {
                const wrote = runChase();
                toast(
                  wrote === 0
                    ? "Nothing to chase. Everyone has answered or was nudged today."
                    : `Done. ${wrote} ${wrote === 1 ? "thing" : "things"} handled.`,
                );
              }}
            >
              <Zap className="h-4 w-4" />
              Chase now
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-lg"
              onClick={() => {
                runRecap();
                toast("Recap sent.");
              }}
            >
              <Newspaper className="h-4 w-4" />
              Send recap now
            </button>
          </div>
          <p className="mt-2 text-xs text-muted">
            {BRAND.name} does this on its own every 15 minutes. These buttons just skip the wait.
          </p>
        </>
      )}

      <section className="paper-card mt-6 p-4 sm:p-5">
        <h2 className="font-display text-xl font-bold">Timeline</h2>
        {group.log.length === 0 ? (
          <p className="mt-2 text-sm text-muted">
            {shared
              ? "Nothing yet. When a poll reaches its deadline, the result shows up here."
              : "Nothing yet. Press \u201cChase now\u201d to see it work."}
          </p>
        ) : (
          <ol className="relative ml-1.5 mt-3 space-y-4 border-l-[1.5px] border-dashed border-ink/40 pl-5">
            {group.log.map((entry) => (
              <li key={entry.id} className="animate-land relative text-sm">
                <span className="absolute -left-[26.5px] top-1 h-3 w-3 rounded-full border-[1.5px] border-ink bg-cobalt" />
                <p>
                  <span className="mr-1.5 rounded bg-cobalt px-1 py-0.5 align-middle text-[9px] font-bold uppercase tracking-wider text-white">
                    {BRAND.name}
                  </span>
                  {entry.text}
                </p>
                {entry.lines && (
                  <ul className="mt-1.5 space-y-0.5 rounded-lg bg-sand px-3 py-2 text-[13px]">
                    {entry.lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
                <p className="mt-0.5 text-xs text-muted">
                  {ago(entry.at, now)}
                  {!shared && ` · ${entry.emails} ${entry.emails === 1 ? "email" : "emails"} sent`}
                  {entry.cardId && group.cards.some((c) => c.id === entry.cardId) && (
                    <>
                      {" · "}
                      <Link href={links.card(entry.cardId)} className="underline underline-offset-2">
                        open card
                      </Link>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
