"use client";
// The "Changes" tab: lock what was agreed, then check every later message against it.
import { useEffect, useState } from "react";
import type { ScopeCheckEntry, ScopeFlag, ScopeState } from "../scope/types";
import { MAX_CHARS } from "./EvidencePane";
import { Button, Icon, Tag, copyText } from "./ui";

const KIND: Record<ScopeFlag["kind"], { label: string; tone: "red" | "amber" | "sky" | "slate" }> = {
  addition: { label: "Something extra", tone: "amber" },
  "deadline-change": { label: "Date changed", tone: "red" },
  "budget-change": { label: "Budget changed", tone: "red" },
  contradiction: { label: "Conflicts with what was agreed", tone: "red" },
};

export interface ScopeUi {
  scope: ScopeState | undefined;
  /** How many confirmed points a lock would contain right now. */
  lockable: number;
  busy: boolean;
  /** The newest client reply in the conversation, offered as a shortcut. */
  latestReply: string | null;
  onLock: () => void;
  onRemove: () => void;
  onCheck: (message: string) => Promise<boolean>;
  onNotify: (message: string) => void;
}

const when = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** The message with the flagged words highlighted, so the owner sees exactly what set the alarm off. */
function MarkedMessage({ message, flags }: { message: string; flags: ScopeFlag[] }) {
  const sorted = [...flags].sort((a, b) => a.start - b.start);
  const parts: React.ReactNode[] = [];
  let pos = 0;
  sorted.forEach((f, i) => {
    if (f.start < pos || f.end > message.length) return;
    if (f.start > pos) parts.push(message.slice(pos, f.start));
    parts.push(<mark key={f.id} className="rounded bg-ask-bg px-0.5 text-ink underline decoration-ask-line decoration-2 underline-offset-2"><span className="sr-only">Flag {i + 1}: </span>{message.slice(f.start, f.end)}</mark>);
    pos = f.end;
  });
  parts.push(message.slice(pos));
  return <p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl bg-bubble px-3 py-2 text-sm leading-relaxed text-ink">{parts}</p>;
}

function FlagCard({ flag, n }: { flag: ScopeFlag; n: number }) {
  const k = KIND[flag.kind];
  return (
    <li className="rounded-2xl border border-line bg-white p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-faint">{n}</span>
        <Tag tone={k.tone}>{k.label}</Tag>
        <p className="min-w-0 flex-1 text-[15px] font-medium text-ink">{flag.summary}</p>
      </div>
      <p className="mt-2 rounded-xl bg-bubble px-3 py-2 text-sm italic text-ink">&ldquo;{oneLine(flag.quote)}&rdquo;</p>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1 font-medium text-ok-fg"><Icon name="shield" className="h-3.5 w-3.5" /> Found in the client&apos;s message</span>
        <span className="text-faint">{flag.source === "ai" ? "Spotted by the AI, confirmed by our code" : "Found by our built-in rules"}</span>
      </p>
      {flag.from && (
        <p className="mt-2 text-sm text-soft">
          Agreed: <span className="font-medium text-ink">{flag.from}</span>
          {flag.to ? <> &nbsp;→&nbsp; Now: <span className="font-medium text-ink">{flag.to}</span></> : <> &nbsp;→&nbsp; <span className="text-faint">the message gives no figure</span></>}
        </p>
      )}
      {flag.refersToText && <p className="mt-2 text-sm text-soft">Agreed point: <span className="text-ink">{flag.refersToText}</span></p>}
    </li>
  );
}

function Replies({ entry, onNotify }: { entry: ScopeCheckEntry; onNotify: (m: string) => void }) {
  const r = entry.result.replies;
  const [which, setWhich] = useState<"included" | "extra">("extra");
  const [text, setText] = useState(r?.extra ?? "");
  useEffect(() => { if (r) setText(r[which]); }, [which, r]);
  if (!r) return null;
  const OPTIONS = [
    { id: "extra" as const, label: "This needs more time or budget", hint: "Ask before doing the extra work" },
    { id: "included" as const, label: "This is included", hint: "Agree, no extra charge" },
  ];
  return (
    <div className="mt-4 rounded-2xl border border-line bg-paper/60 p-4">
      <p className="text-[15px] font-semibold text-ink">Reply to your client</p>
      <p className="mb-3 text-sm text-soft">Pick how you want to answer. You can edit the text before you copy it.</p>
      <div role="radiogroup" aria-label="How do you want to answer?" className="mb-3 grid gap-2 sm:grid-cols-2">
        {OPTIONS.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={which === o.id} onClick={() => setWhich(o.id)}
            className={`rounded-xl border p-3 text-left transition ${which === o.id ? "border-accent bg-accent-soft" : "border-line bg-white hover:border-line-strong"}`}>
            <span className="block text-sm font-medium text-ink">{o.label}</span>
            <span className="block text-xs text-soft">{o.hint}</span>
          </button>
        ))}
      </div>
      <label className="sr-only" htmlFor={`reply-${entry.id}`}>Reply text</label>
      <textarea id={`reply-${entry.id}`} value={text} onChange={(e) => setText(e.target.value)} rows={9}
        className="w-full resize-y rounded-xl border border-line-strong bg-white p-3 text-sm leading-relaxed text-ink focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15" />
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" icon="copy" onClick={async () => onNotify(await copyText(text) ? "Reply copied. Paste it into your email or chat." : "Couldn't copy. Select the text and copy it yourself.")}>Copy reply</Button>
        <Button size="sm" variant="ghost" icon="arrowLeft" onClick={() => setText(r[which])}>Reset text</Button>
      </div>
    </div>
  );
}

function CheckResult({ entry, onNotify, defaultOpen }: { entry: ScopeCheckEntry; onNotify: (m: string) => void; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const { result } = entry;
  const n = result.flags.length;
  return (
    <section className={`rounded-3xl border bg-white p-5 ${n > 0 ? "border-ask-line" : "border-ok-line"}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-start gap-3 text-left">
        <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${n > 0 ? "bg-ask-bg text-ask-fg" : "bg-ok-bg text-ok-fg"}`}>
          <Icon name={n > 0 ? "alert" : "check"} className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-ink">
            {n === 0 ? "Nothing goes beyond what was agreed" : `${n} ${n === 1 ? "thing goes" : "things go"} beyond what was agreed`}
          </span>
          <span className="block truncate text-sm text-soft">{when(entry.at)} · {oneLine(entry.message).slice(0, 90)}</span>
        </span>
        <Icon name="chevron" className={`mt-1.5 h-4 w-4 shrink-0 text-faint transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-4 space-y-3">
          {result.mode === "degraded" && (
            <p role="status" className="flex items-start gap-2 rounded-xl bg-ask-bg p-3 text-sm text-ask-fg">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{result.notice ?? "The AI wasn't available."} We checked dates, amounts and common &ldquo;can you also…&rdquo; wording only, so subtler changes may be missed.</span>
            </p>
          )}
          <MarkedMessage message={entry.message} flags={result.flags} />
          {n > 0 && <ol className="space-y-2.5">{result.flags.map((f, i) => <FlagCard key={f.id} flag={f} n={i + 1} />)}</ol>}
          {n === 0 && <p className="text-sm text-soft">We found no new work, no change of date and no change of budget in this message.</p>}
          {result.dropped > 0 && (
            <p className="text-xs text-faint">{result.dropped} {result.dropped === 1 ? "suggestion" : "suggestions"} from the AI {result.dropped === 1 ? "was" : "were"} discarded because we couldn&apos;t find proof in the message.</p>
          )}
          <Replies entry={entry} onNotify={onNotify} />
        </div>
      )}
    </section>
  );
}

export function ScopePanel({ ui }: { ui: ScopeUi }) {
  const { scope } = ui;
  const [draft, setDraft] = useState("");
  const [showPoints, setShowPoints] = useState(false);
  const tooLong = draft.length > MAX_CHARS;
  const empty = draft.trim() === "";

  if (!scope) {
    return (
      <section className="rounded-3xl border border-line bg-white p-6">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent"><Icon name="shield" /></span>
        <h2 className="mt-3 text-lg font-semibold tracking-tight text-ink">Protect what you agreed</h2>
        <p className="mt-1 text-[15px] text-soft">
          Once you and your client have agreed what is included, lock it. After that, paste any later message and we&apos;ll show if it adds work,
          moves the date, changes the budget or contradicts what was agreed, with the client&apos;s own words as proof and a reply ready to send.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" icon="lock" onClick={ui.onLock} disabled={ui.lockable === 0}>
            Lock as agreed scope{ui.lockable > 0 ? ` (${ui.lockable} ${ui.lockable === 1 ? "point" : "points"})` : ""}
          </Button>
          {ui.lockable === 0 && <span className="text-sm text-faint">Nothing is confirmed yet. Mark a point as confirmed on the Overview tab first.</span>}
        </div>
        {ui.lockable > 0 && <p className="mt-3 text-xs text-faint">Only points the client stated clearly, or that you confirmed yourself, are locked. Vague or missing points are left out.</p>}
      </section>
    );
  }

  const { lock, checks } = scope;
  const submit = async () => {
    if (empty || tooLong || ui.busy) return;
    const ok = await ui.onCheck(draft);
    if (ok) setDraft("");
  };

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-line bg-white p-5">
        <div className="flex flex-wrap items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ok-bg text-ok-fg"><Icon name="lock" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold text-ink">Agreed scope locked on {when(lock.lockedAt)}</h2>
            <p className="text-sm text-soft">
              {lock.points.length} agreed {lock.points.length === 1 ? "point" : "points"}
              {lock.deadline ? ` · date ${lock.deadline.text}` : " · no date agreed"}
              {lock.budget ? ` · budget ${lock.budget.text}` : " · no budget agreed"}
            </p>
          </div>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setShowPoints(!showPoints)} icon="list">{showPoints ? "Hide points" : "See points"}</Button>
            <Button size="sm" variant="ghost" onClick={ui.onLock} icon="lock" disabled={ui.busy}>Lock again</Button>
            <Button size="sm" variant="danger" onClick={ui.onRemove} icon="trash" disabled={ui.busy}>Remove</Button>
          </div>
        </div>
        {showPoints && (
          <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
            {lock.points.map((p) => (
              <li key={p.id} className="px-3 py-2 text-sm"><span className="text-ink">{p.statement}</span> <span className="text-faint">· &ldquo;{oneLine(p.quote)}&rdquo;</span></li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-3xl border border-line bg-white p-5">
        <label htmlFor="scope-message" className="text-[15px] font-semibold text-ink">Check a new message</label>
        <p className="mb-2 text-sm text-soft">Paste what your client wrote after you agreed. We compare it with the locked scope.</p>
        <textarea id="scope-message" value={draft} onChange={(e) => setDraft(e.target.value)} disabled={ui.busy} rows={5}
          placeholder={"For example: “Looks great! Can you also add a chat feature? And can we launch a week earlier?”"}
          aria-invalid={tooLong}
          className="w-full resize-y rounded-2xl border border-line-strong bg-paper/40 p-3 text-[15px] leading-relaxed text-ink placeholder:text-faint focus:border-accent focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15 disabled:opacity-60" />
        <div className="mt-1 flex items-center justify-between text-xs">
          <span className={tooLong ? "text-must" : "text-faint"}>{tooLong ? "This is too long. Paste only the newest message." : "Only the new message, not the whole thread."}</span>
          <span className={`font-mono ${tooLong ? "text-must" : "text-faint"}`}>{draft.length.toLocaleString("en")} / {MAX_CHARS.toLocaleString("en")}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" icon="shield" onClick={() => void submit()} disabled={empty || tooLong || ui.busy}>
            {ui.busy ? "Checking…" : "Check against agreed scope"}
          </Button>
          {ui.latestReply && draft.trim() !== ui.latestReply.trim() && (
            <Button size="sm" variant="ghost" icon="message" onClick={() => setDraft(ui.latestReply!.slice(0, MAX_CHARS))} disabled={ui.busy}>Use the latest reply</Button>
          )}
        </div>
        {ui.busy && <p role="status" className="mt-3 flex items-center gap-2 text-sm text-soft"><span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden="true" /> Comparing with what was agreed…</p>}
      </section>

      {checks.length === 0 && !ui.busy && (
        <p className="rounded-2xl bg-bubble p-4 text-sm text-soft">No messages checked yet. When your client writes again, paste the message above.</p>
      )}
      {checks.map((c, i) => <CheckResult key={c.id} entry={c} onNotify={ui.onNotify} defaultOpen={i === 0} />)}
    </div>
  );
}
