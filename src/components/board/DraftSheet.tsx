"use client";

import { Renderer } from "@openuidev/react-lang";
import { Code2, Flame, Plus, Trash2, X } from "lucide-react";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { BRAND } from "@/lib/brand";
import { KIND } from "@/lib/kinds";
import { planToOpenUI } from "@/lib/openui/codec";
import { rollcallLibrary } from "@/lib/openui/library";
import { planNames } from "@/lib/plan";
import { applyDraft, toDraft } from "@/lib/planner/edit";
import { draftProblem, materialize, memberNamed } from "@/lib/planner/materialize";
import type { Draft, PlanDraft } from "@/lib/planner/schema";
import { useGroup } from "@/lib/store";
import type { Card } from "@/lib/types";
import type { DraftOrigin } from "./Composer";

const LABEL = "mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted";

const TITLE_HINT: Record<Draft["kind"], string> = {
  poll: "What are we voting on?",
  when: "Which day works?",
  wheel: "Who's driving?",
  rsvp: "Who's in for Saturday?",
  countdown: "Saturday dinner",
  bring: "What are we bringing?",
  todos: "Before we go",
  itinerary: "Saturday at the lake",
  split: "Trip costs",
  note: "Cabin rules",
  question: "Best thing you ate this month?",
  checkin: "7-day push-up challenge",
  photos: "Photos from the trip",
  place: "Where we're meeting",
  link: "Cabin booking",
  rides: "Rides to the lake",
  chipin: "Gift for Mei",
  bill: "Dinner at Thai Basil",
};

function ListField({
  label,
  values,
  onChange,
  placeholder,
  max = 12,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  max?: number;
}) {
  const rows = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (i: number) => setTimeout(() => rows.current[i]?.focus(), 0);

  // Enter moves to the next line (adding one at the end). Backspace on an empty line removes it.
  const onKey = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (i === values.length - 1) {
        if (!values[i].trim() || values.length >= max) return;
        onChange([...values, ""]);
      }
      focus(i + 1);
    } else if (e.key === "Backspace" && values[i] === "" && values.length > 1) {
      e.preventDefault();
      onChange(values.filter((_, j) => j !== i));
      focus(Math.max(0, i - 1));
    }
  };

  return (
    <div>
      <span className={LABEL}>{label}</span>
      <div className="space-y-1.5">
        {values.map((value, i) => (
          <div key={i} className="flex gap-1.5">
            <input
              ref={(el) => {
                rows.current[i] = el;
              }}
              className="field !py-1.5"
              value={value}
              placeholder={`${placeholder} ${i + 1}`}
              maxLength={80}
              enterKeyHint="next"
              aria-label={`${label} ${i + 1}`}
              onKeyDown={(e) => onKey(e, i)}
              onChange={(e) => onChange(values.map((v, j) => (j === i ? e.target.value : v)))}
            />
            <button
              type="button"
              aria-label={`Remove ${value || `${placeholder} ${i + 1}`}`}
              onClick={() => onChange(values.filter((_, j) => j !== i))}
              className="shrink-0 rounded-lg px-2 text-muted hover:bg-ink/[0.06] hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      {values.length < max && (
        <button
          type="button"
          onClick={() => {
            onChange([...values, ""]);
            focus(values.length);
          }}
          className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold text-cobalt"
        >
          <Plus className="h-4 w-4" />
          Add
        </button>
      )}
    </div>
  );
}

/** "2026-12-19T19:00" for a datetime-local input, in the user's timezone. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Fields({
  draft,
  onChange,
  editing = false,
}: {
  draft: Draft;
  onChange: (next: Draft) => void;
  /** The card is already posted, so only its wording is on offer. */
  editing?: boolean;
}) {
  switch (draft.kind) {
    case "poll":
      return (
        <ListField
          label="Options"
          values={draft.options}
          placeholder="Option"
          max={8}
          onChange={(options) => onChange({ ...draft, options })}
        />
      );
    case "when":
      return (
        <ListField
          label="Times to choose from"
          values={draft.slots}
          placeholder="Time"
          max={8}
          onChange={(slots) => onChange({ ...draft, slots })}
        />
      );
    case "wheel":
      if (editing) {
        return (
          <ListField
            label="Names"
            values={draft.names}
            placeholder="Name"
            onChange={(names) => onChange({ ...draft, names })}
          />
        );
      }
      return (
        <>
          <div>
            <span className={LABEL}>Who goes on the wheel</span>
            <select
              className="field !py-1.5"
              value={draft.source}
              aria-label="Who goes on the wheel"
              onChange={(e) =>
                onChange({
                  ...draft,
                  source: e.target.value as typeof draft.source,
                  names: e.target.value === "custom" && draft.names.length === 0 ? ["", ""] : draft.names,
                })
              }
            >
              <option value="members">Everyone in the group</option>
              <option value="going">Only people who said yes</option>
              <option value="custom">My own list</option>
            </select>
          </div>
          {draft.source === "custom" && (
            <ListField
              label="Names"
              values={draft.names}
              placeholder="Name"
              onChange={(names) => onChange({ ...draft, names })}
            />
          )}
        </>
      );
    case "countdown":
      return (
        <div>
          <span className={LABEL}>When</span>
          <input
            type="datetime-local"
            className="field !py-1.5"
            aria-label="When"
            value={toLocalInput(draft.at)}
            onChange={(e) => {
              const d = new Date(e.target.value);
              onChange({ ...draft, at: Number.isNaN(d.getTime()) ? "" : d.toISOString() });
            }}
          />
        </div>
      );
    case "bring":
      return (
        <ListField
          label="Things to bring"
          values={draft.items}
          placeholder="Item"
          onChange={(items) => onChange({ ...draft, items })}
        />
      );
    case "todos":
      return (
        <ListField
          label="To-dos"
          values={draft.items}
          placeholder="To-do"
          onChange={(items) => onChange({ ...draft, items })}
        />
      );
    case "itinerary":
      return (
        <div>
          <span className={LABEL}>Stops</span>
          <div className="space-y-1.5">
            {draft.stops.map((stop, i) => (
              <div key={i} className="flex gap-1.5">
                <input
                  className="field !w-24 shrink-0 !py-1.5"
                  value={stop.time}
                  placeholder="8:00 AM"
                  maxLength={20}
                  aria-label={`Stop ${i + 1} time`}
                  onChange={(e) =>
                    onChange({
                      ...draft,
                      stops: draft.stops.map((s, j) => (j === i ? { ...s, time: e.target.value } : s)),
                    })
                  }
                />
                <input
                  className="field !py-1.5"
                  value={stop.label}
                  placeholder="What happens"
                  maxLength={80}
                  aria-label={`Stop ${i + 1}`}
                  onChange={(e) =>
                    onChange({
                      ...draft,
                      stops: draft.stops.map((s, j) => (j === i ? { ...s, label: e.target.value } : s)),
                    })
                  }
                />
                <button
                  type="button"
                  aria-label={`Remove stop ${i + 1}`}
                  onClick={() => onChange({ ...draft, stops: draft.stops.filter((_, j) => j !== i) })}
                  className="shrink-0 rounded-lg px-2 text-muted hover:bg-ink/[0.06] hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onChange({ ...draft, stops: [...draft.stops, { time: "", label: "" }] })}
            className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold text-cobalt"
          >
            <Plus className="h-4 w-4" />
            Add a stop
          </button>
        </div>
      );
    case "split":
      if (editing) return null;
      return (
        <p className="text-sm text-muted">
          {draft.expenses.length === 0
            ? "Starts empty. Anyone can add what they paid once it's posted."
            : draft.expenses.map((e) => `${e.label} $${e.amount.toFixed(2)}`).join(" · ")}
        </p>
      );
    case "note":
      return (
        <div>
          <span className={LABEL}>The note</span>
          <textarea
            className="field min-h-24"
            value={draft.body}
            maxLength={400}
            aria-label="The note"
            placeholder="What should everyone see?"
            onChange={(e) => onChange({ ...draft, body: e.target.value })}
          />
        </div>
      );
    case "checkin":
      return (
        <div>
          <span className={LABEL}>How many days</span>
          <input
            type="number"
            min={2}
            max={31}
            className="field !w-28 !py-1.5"
            aria-label="How many days"
            value={draft.days}
            onChange={(e) => onChange({ ...draft, days: Math.min(31, Math.max(2, Number(e.target.value) || 7)) })}
          />
        </div>
      );
    case "place":
      return (
        <>
          <div>
            <span className={LABEL}>Place or address</span>
            <input
              className="field !py-1.5"
              value={draft.address}
              maxLength={160}
              aria-label="Place or address"
              placeholder="Blue Door Cafe, 12 Main Street"
              onChange={(e) => onChange({ ...draft, address: e.target.value })}
            />
          </div>
          <NoteField value={draft.note} onChange={(note) => onChange({ ...draft, note })} placeholder="Table is under Sam" />
        </>
      );
    case "link":
      return (
        <>
          <div>
            <span className={LABEL}>Web address</span>
            <input
              className="field !py-1.5"
              type="url"
              inputMode="url"
              value={draft.url}
              maxLength={500}
              aria-label="Web address"
              placeholder="example.com/booking"
              autoCapitalize="none"
              autoCorrect="off"
              onChange={(e) => onChange({ ...draft, url: e.target.value })}
            />
          </div>
          <NoteField value={draft.note} onChange={(note) => onChange({ ...draft, note })} placeholder="Book by Friday" />
        </>
      );
    case "chipin":
      return (
        <div>
          <span className={LABEL}>How much to collect</span>
          <div className="flex items-center gap-1.5">
            <span className="text-lg font-bold" aria-hidden="true">
              $
            </span>
            <input
              type="number"
              min={1}
              step="any"
              inputMode="decimal"
              className="field !w-32 !py-1.5"
              aria-label="How much to collect, in dollars"
              value={Number.isFinite(draft.goal) ? draft.goal : ""}
              onChange={(e) => onChange({ ...draft, goal: e.target.value === "" ? Number.NaN : Number(e.target.value) })}
            />
          </div>
        </div>
      );
    case "rides":
      return editing ? null : <p className="text-sm text-muted">Starts empty. Drivers add their car once it&apos;s posted.</p>;
    case "bill": {
      const lines = draft.items;
      const sub = lines.reduce((sum, l) => sum + (Number.isFinite(l.amount) ? Math.round(l.amount * 100) : 0), 0);
      const extra = Number.isFinite(draft.extra) ? Math.round(draft.extra * 100) : 0;
      const setLine = (i: number, next: { label: string; amount: number }) =>
        onChange({ ...draft, items: lines.map((l, n) => (n === i ? next : l)) });
      const amount = (v: string) => (v === "" ? Number.NaN : Number(v));
      return (
        <>
          <div>
            <span className={LABEL}>What was on the bill</span>
            <ul className="space-y-1.5">
              {lines.map((line, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <input
                    className="field !py-1.5"
                    value={line.label}
                    maxLength={80}
                    aria-label={`Item ${i + 1}`}
                    placeholder="Pad thai"
                    onChange={(e) => setLine(i, { ...line, label: e.target.value })}
                  />
                  <input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    className="field !w-24 !py-1.5 text-right tabular-nums"
                    aria-label={`Price of item ${i + 1}`}
                    value={Number.isFinite(line.amount) ? line.amount : ""}
                    onChange={(e) => setLine(i, { ...line, amount: amount(e.target.value) })}
                  />
                  <button
                    type="button"
                    aria-label={`Remove item ${i + 1}`}
                    onClick={() => onChange({ ...draft, items: lines.filter((_, n) => n !== i) })}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-ink/[0.06] hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => onChange({ ...draft, items: [...lines, { label: "", amount: Number.NaN }] })}
              className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold text-cobalt"
            >
              <Plus className="h-4 w-4" />
              Add an item
            </button>
          </div>
          <div className="flex flex-wrap gap-3">
            <div>
              <span className={LABEL}>Tax, service and tip</span>
              <input
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                className="field !w-32 !py-1.5 text-right tabular-nums"
                aria-label="Tax, service and tip together"
                value={Number.isFinite(draft.extra) ? draft.extra : ""}
                onChange={(e) => onChange({ ...draft, extra: e.target.value === "" ? 0 : Number(e.target.value) })}
              />
            </div>
            <div className="min-w-0 flex-1">
              <span className={LABEL}>Where</span>
              <input
                className="field !py-1.5"
                value={draft.place ?? ""}
                maxLength={120}
                aria-label="Where"
                placeholder="Thai Basil"
                onChange={(e) => onChange({ ...draft, place: e.target.value || null })}
              />
            </div>
          </div>
          <p className="text-sm">
            Total <b className="tabular-nums">{((sub + extra) / 100).toFixed(2)}</b>
            <span className="text-muted"> · items {(sub / 100).toFixed(2)} + {(extra / 100).toFixed(2)} tax &amp; tip</span>
          </p>
        </>
      );
    }
    default:
      return null;
  }
}

function NoteField({
  value,
  onChange,
  placeholder,
}: {
  value: string | null;
  onChange: (next: string | null) => void;
  placeholder: string;
}) {
  return (
    <div>
      <span className={LABEL}>Note (optional)</span>
      <input
        className="field !py-1.5"
        value={value ?? ""}
        maxLength={200}
        aria-label="Note"
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value || null)}
      />
    </div>
  );
}

/** The fields for one card: its title, then whatever that kind needs. */
function DraftEditor({
  draft,
  onChange,
  problem,
  onRemove,
  editing = false,
  autoFocus = false,
  delay = 0,
}: {
  draft: Draft;
  onChange: (next: Draft) => void;
  problem: string | null;
  onRemove?: () => void;
  editing?: boolean;
  autoFocus?: boolean;
  delay?: number;
}) {
  const info = KIND[draft.kind];
  const Icon = info.icon;
  return (
    <section className="paper-card animate-land space-y-3 p-3.5" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-center justify-between">
        <span className="stamp">
          <Icon className="h-3 w-3" strokeWidth={2.5} />
          {info.stamp}
        </span>
        {onRemove && (
          <button
            type="button"
            aria-label={`Remove the ${info.name} card`}
            onClick={onRemove}
            className="-mr-1 rounded-lg p-1.5 text-muted hover:bg-ink/[0.06] hover:text-danger"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      <div>
        <span className={LABEL}>Title</span>
        <input
          className="field font-display !text-lg font-bold"
          value={draft.title}
          maxLength={100}
          aria-label="Title"
          placeholder={TITLE_HINT[draft.kind]}
          autoFocus={autoFocus}
          onChange={(e) => onChange({ ...draft, title: e.target.value })}
        />
      </div>
      <Fields draft={draft} onChange={onChange} editing={editing} />
      {problem && <p className="text-xs font-semibold text-danger">{problem}</p>}
    </section>
  );
}

/** Which plan a card belongs to. Cards in the same plan are read together in the Plan view. */
function PlanField({ value, onChange, names }: { value: string; onChange: (next: string) => void; names: string[] }) {
  return (
    <div className="mt-3">
      <label htmlFor="plan-name" className={LABEL}>
        Part of a plan (optional)
      </label>
      <input
        id="plan-name"
        className="field !py-1.5"
        value={value}
        maxLength={40}
        list="plan-names"
        placeholder={names[0] ?? "Lake trip"}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id="plan-names">
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </div>
  );
}

/** Enter in a one-line field, or Cmd/Ctrl+Enter anywhere, sends the form. */
function sendOnShortcut(e: KeyboardEvent<HTMLFormElement>) {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    e.currentTarget.requestSubmit();
  }
}

/**
 * The preview. Every draft opens here first, as something you can edit, and
 * nothing reaches the group until you tap Post.
 */
export function DraftSheet({
  initial,
  source,
  provider,
  origin,
  onClose,
  onPosted,
}: {
  initial: PlanDraft;
  source: "ai" | "rules" | "manual";
  /** Which service wrote the draft, when a model did. */
  provider?: string;
  /** Made from a pasted chat or a photo of a bill. */
  origin?: DraftOrigin;
  onClose: () => void;
  onPosted: (firstCardId: string) => void;
}) {
  const { group, me, now, dispatch, newId, toast } = useGroup();
  const [plan, setPlan] = useState(initial);
  const [showSource, setShowSource] = useState(false);
  // The plan as it stands, including any edits made here, written as OpenUI Lang.
  // The preview below is drawn from this text by OpenUI's Renderer.
  const program = planToOpenUI(plan);

  const names = planNames(group);
  const problems = plan.cards.map((d) => draftProblem(d, now));
  const firstProblem = problems.find(Boolean);
  const count = plan.cards.length;
  // People named in a pasted chat who aren't in this group: what they said, or paid, is left out.
  const known = (who: string) => Boolean(memberNamed(group.members, who, me));
  const said = plan.cards.flatMap((d) => ("said" in d ? (d.said ?? []) : []));
  const payers = plan.cards.flatMap((d) => (d.kind === "split" ? d.expenses.map((e) => e.paidBy).filter((p): p is string => Boolean(p)) : []));
  const strangers = [...new Set([...said.map((s) => s.who), ...payers].filter((who) => !known(who)))];
  const quotes = said.filter((s) => known(s.who)).length;

  const post = (e?: FormEvent) => {
    e?.preventDefault();
    if (count === 0 || firstProblem) return;
    const cards = materialize(plan, { group, actor: me, now: Date.now(), newId });
    if (cards.length === 0) return;
    dispatch({ type: "cards.post", cards });
    toast(cards.length === 1 ? "Posted. Everyone can see it." : `Posted ${cards.length} cards. Everyone can see them.`, {
      label: "Undo",
      run: () => cards.forEach((card) => dispatch({ type: "card.remove", cardId: card.id })),
    });
    onPosted(cards[0].id);
  };

  return (
    <Sheet
      title={
        source === "manual"
          ? `New ${KIND[plan.cards[0]?.kind ?? "note"].name.toLowerCase()}`
          : origin === "photo"
            ? "Check the bill"
            : count === 1
              ? "Check the card"
              : `Check the ${count} cards`
      }
      onClose={onClose}
      footer={
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-xs text-muted">{firstProblem ?? "Ctrl or ⌘ + Enter posts too."}</p>
          <button type="submit" form="draft-form" className="btn btn-primary btn-lg shrink-0" disabled={count === 0 || Boolean(firstProblem)}>
            {count > 1 ? `Post ${count} cards` : "Post"}
          </button>
        </div>
      }
    >
      {origin === "chat" ? (
        <div className="mb-3 rounded-xl bg-highlight/60 px-3 py-2 text-sm leading-relaxed">
          <p className="flex items-center gap-1.5 font-bold">
            <Flame className="h-4 w-4" aria-hidden="true" />
            Burned from your chat
          </p>
          <p className="mt-0.5">
            {quotes > 0
              ? `${quotes} ${quotes === 1 ? "answer" : "answers"} found in what people said. Each shows on its card as a quote, and only counts once that person taps "That's right".`
              : "Change anything, or remove what you don't want."}
          </p>
          {strangers.length > 0 && (
            <p className="mt-1 text-xs text-ink/70">
              Not in this group yet: {strangers.join(", ")}. What they said or paid is left out. Invite them, then they can answer themselves.
            </p>
          )}
        </div>
      ) : origin === "photo" ? (
        <p className="mb-3 rounded-xl bg-highlight/60 px-3 py-2 text-sm leading-relaxed">
          <b>Read from your photo.</b> Check each price against the bill, then post it: everyone taps what they had, and tax and tip are
          shared in proportion.
        </p>
      ) : (
        source !== "manual" && (
          <p className="mb-3 text-sm text-muted">
            {BRAND.name} drafted these from your sentence. Change anything, or remove what you don&apos;t want.
          </p>
        )
      )}
      {plan.plan && count > 1 && (
        <p className="mb-3 text-xs text-muted">
          Plan · <b className="text-ink">{plan.plan}</b>
        </p>
      )}
      {source !== "manual" && count > 0 && (
        <section className="mb-4 rounded-2xl border-[1.5px] border-ink/20 bg-sand/50 p-3" aria-label="Preview">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted">
              Preview
              <span className="ml-1.5 normal-case tracking-normal">
                {source === "ai"
                  ? `written by ${provider === "gateway" ? "OpenUI Gateway" : "Nebius"} in OpenUI Lang`
                  : "written by the built-in planner in OpenUI Lang"}
              </span>
            </p>
            <button
              type="button"
              onClick={() => setShowSource((v) => !v)}
              aria-expanded={showSource}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-cobalt hover:bg-ink/[0.06]"
            >
              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
              {showSource ? "Hide OpenUI Lang" : "View OpenUI Lang"}
            </button>
          </div>
          <Renderer library={rollcallLibrary} response={program} isStreaming={false} />
          {showSource && (
            <pre className="mt-3 max-h-56 overflow-auto rounded-xl border border-ink/20 bg-white p-3 font-mono text-[11px] leading-relaxed">
              {program}
            </pre>
          )}
        </section>
      )}
      <form id="draft-form" onSubmit={post} onKeyDown={sendOnShortcut} className="space-y-3">
        {plan.cards.map((draft, i) => (
          <DraftEditor
            key={i}
            draft={draft}
            problem={problems[i]}
            autoFocus={i === 0 && source === "manual"}
            delay={i * 60}
            onChange={(next) => setPlan({ ...plan, cards: plan.cards.map((d, j) => (j === i ? next : d)) })}
            onRemove={count > 1 ? () => setPlan({ ...plan, cards: plan.cards.filter((_, j) => j !== i) }) : undefined}
          />
        ))}
        {source === "manual" && (
          <PlanField value={plan.plan ?? ""} names={names} onChange={(next) => setPlan({ ...plan, plan: next || null })} />
        )}
      </form>
    </Sheet>
  );
}

/** Change a card that is already on the board. Answers people gave stay with it. */
export function EditCardSheet({ card, onClose }: { card: Card; onClose: () => void }) {
  const { group, now, dispatch, newId, toast } = useGroup();
  const [draft, setDraft] = useState(() => toDraft(card));
  const [plan, setPlan] = useState(card.plan ?? "");
  // A countdown that has already passed can still have its title fixed.
  const problem = draft.kind === "countdown" && draft.at ? (draft.title.trim() ? null : "Give it a title") : draftProblem(draft, now);

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (problem) return;
    const next = applyDraft(card, draft, newId);
    if (!next) return;
    dispatch({ type: "card.edit", cardId: card.id, card: { ...next, plan: plan.trim() || undefined } });
    toast("Saved.");
    onClose();
  };

  return (
    <Sheet
      title={`Edit ${KIND[card.kind].name.toLowerCase()}`}
      onClose={onClose}
      footer={
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-xs text-muted">{problem ?? "Answers people already gave are kept."}</p>
          <button type="submit" form="edit-form" className="btn btn-primary btn-lg shrink-0" disabled={Boolean(problem)}>
            Save
          </button>
        </div>
      }
    >
      <form id="edit-form" onSubmit={save} onKeyDown={sendOnShortcut}>
        <DraftEditor draft={draft} problem={problem} onChange={setDraft} editing autoFocus />
        <PlanField value={plan} names={planNames(group)} onChange={setPlan} />
      </form>
    </Sheet>
  );
}
