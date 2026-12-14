"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AuditResult } from "../stage3/types";
import { buildMarks, clipSegments, segment, type MarkRef, type Segment } from "../lib/highlight";
import { SAMPLES } from "../lib/samples";
import { ACCEPTED, readPickedFile } from "../lib/upload";
import type { ThreadPart } from "../lib/session";
import { Button, Icon } from "./ui";

export const MAX_CHARS = 20_000;

// ---------------------------------------------------------------------------
// The paste box (first screen, and "Edit message")
// ---------------------------------------------------------------------------
export function MessageInput(props: {
  value: string; onChange: (v: string) => void; maskPII: boolean; onMaskPII: (v: boolean) => void;
  onSubmit: () => void; busy: boolean; error: string | null; onCancelEdit?: () => void;
  /** True for Google sign-in: briefs are also kept on the account. */
  synced?: boolean;
}) {
  const { value, busy } = props;
  const tooLong = value.length > MAX_CHARS;
  const empty = value.trim() === "";
  const [touched, setTouched] = useState(false);
  const showEmpty = touched && empty;
  const [fileMsg, setFileMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  async function pick(file: File | undefined) {
    if (!file) return;
    const r = await readPickedFile(file);
    if (fileInput.current) fileInput.current.value = ""; // so picking the same file again works
    if (!r.ok) { setFileMsg({ tone: "bad", text: r.error }); return; }
    props.onChange(empty ? r.text : value.trimEnd() + "\n\n" + r.text);
    setTouched(false);
    setFileMsg({ tone: "ok", text: `Loaded ${file.name}.${r.note ? " " + r.note : ""}${empty ? "" : " It was added below your text."}` });
  }

  return (
    <form className="flex flex-col" onSubmit={(e) => { e.preventDefault(); setTouched(true); if (!empty && !tooLong) props.onSubmit(); }}>
      <label htmlFor="client-message" className="text-sm font-semibold text-ink">Client&apos;s message</label>
      <p className="mb-2 text-sm text-soft">Paste an email, Slack or WhatsApp message exactly as the client wrote it.</p>
      <textarea id="client-message" value={value} disabled={busy}
        onChange={(e) => { props.onChange(e.target.value); if (touched) setTouched(false); }}
        placeholder={"Hi, we need a simple, modern booking portal for our clinic ASAP. Patients should be able to book online…"}
        aria-invalid={tooLong || showEmpty} aria-describedby="message-help"
        className="min-h-[240px] w-full resize-y rounded-2xl border border-line-strong bg-paper/40 p-4 text-[15px] leading-relaxed text-ink placeholder:text-faint focus:border-accent focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15 disabled:opacity-60" />
      <div id="message-help" className="mt-1.5 flex items-center justify-between text-xs">
        <span className={tooLong || showEmpty ? "text-must" : "text-faint"}>
          {tooLong ? "This is too long. Remove older parts of the thread." : showEmpty ? "Paste the client's message first." : "Tip: include the whole message, greetings and all."}
        </span>
        <span className={`font-mono ${tooLong ? "text-must" : "text-faint"}`}>
          {value.length.toLocaleString("en")} / {MAX_CHARS.toLocaleString("en")}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <input ref={fileInput} id="message-file" type="file" accept={ACCEPTED.join(",")} className="sr-only" disabled={busy}
          onChange={(e) => void pick(e.target.files?.[0])} />
        <label htmlFor="message-file" className={`cursor-pointer rounded-full border border-line-strong bg-white px-3 py-1 text-[13px] text-ink hover:border-accent hover:text-accent focus-within:ring-4 focus-within:ring-accent/15 ${busy ? "pointer-events-none opacity-60" : ""}`}>
          Open a .txt, .md or .eml file
        </label>
        {fileMsg && <span role={fileMsg.tone === "bad" ? "alert" : "status"} className={fileMsg.tone === "bad" ? "text-must" : "text-ok-fg"}>{fileMsg.text}</span>}
      </div>

      {empty && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-soft">Or try an example:</span>
          {SAMPLES.map((s) => (
            <button key={s.id} type="button" onClick={() => props.onChange(s.text)}
              className="rounded-full border border-line-strong bg-white px-3 py-1 text-[13px] text-ink hover:border-accent hover:text-accent">
              {s.label}
            </button>
          ))}
        </div>
      )}

      <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-2xl bg-bubble p-3 text-sm">
        <input type="checkbox" checked={props.maskPII} onChange={(e) => props.onMaskPII(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-accent" />
        <span>
          <span className="font-medium text-ink">Hide email addresses and phone numbers from the AI</span>
          <span className="block text-xs text-soft">They&apos;re replaced before the message is sent. Names and addresses are not hidden.</span>
        </span>
      </label>

      {props.error && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-must">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" /> {props.error}
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" icon={busy ? undefined : "check"} disabled={busy} className="h-12 px-6 text-[15px]">
          {busy ? "Checking…" : "Check this request"}
        </Button>
        {props.onCancelEdit && !busy && <Button variant="ghost" onClick={props.onCancelEdit}>Cancel</Button>}
        <span className="flex items-center gap-1.5 text-xs text-faint">
          <Icon name="lock" className="h-3.5 w-3.5" /> {props.synced ? "Saved on this device and your account" : "Saved only in this browser"}
        </span>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// The conversation: one bubble per message, highlights on the exact words
// ---------------------------------------------------------------------------
const TONE: Record<"confirmed" | "unclear" | "vague", string> = {
  confirmed: "bg-ok-bg text-ok-fg",
  unclear: "bg-ask-bg text-ask-fg",
  vague: "underline decoration-[#d97706] decoration-wavy decoration-2 underline-offset-4",
};

function isSelected(seg: Segment, selected: MarkRef | null): boolean {
  if (!selected) return false;
  return seg.marks.some((m) => (m.ref.type === "item" && selected.type === "item" && m.ref.id === selected.id)
    || (m.ref.type === "vague" && selected.type === "vague" && m.ref.index === selected.index));
}

function Highlighted({ segments, selected, onSelect }: {
  segments: Segment[]; selected: MarkRef | null; onSelect: (ref: MarkRef) => void;
}) {
  return (
    <>
      {segments.map((seg) => {
        if (!seg.top) return <span key={seg.start}>{seg.text}</span>;
        const top = seg.top;
        const on = isSelected(seg, selected);
        const label = top.tone === "confirmed" ? "Confirmed point" : top.tone === "unclear" ? "Needs clarifying" : "Vague word";
        return (
          <span key={seg.start} role="button" tabIndex={0} data-selected={on ? "true" : undefined}
            title={`${label}. Click to see details.`}
            onClick={() => onSelect(top.ref)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(top.ref); } }}
            className={`cursor-pointer rounded-[4px] px-[2px] transition-shadow hover:outline-2 hover:outline-accent/40 focus-visible:outline-2 focus-visible:outline-accent ${TONE[top.tone]} ${on ? "mark-selected outline-2 outline-offset-1 outline-accent" : ""}`}>
            {seg.text}
          </span>
        );
      })}
    </>
  );
}

export function ConversationThread(props: {
  text: string; parts: ThreadPart[]; audit: AuditResult; selected: MarkRef | null; scrollKey: number;
  onSelect: (ref: MarkRef) => void;
}) {
  const segments = useMemo(() => segment(props.text, buildMarks(props.audit)), [props.text, props.audit]);
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (props.scrollKey === 0 || !box.current) return;
    box.current.querySelector<HTMLElement>("[data-selected='true']")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [props.scrollKey]);

  return (
    <div ref={box} className="space-y-3">
      {props.parts.map((p, i) => (
        <article key={p.start} className="rounded-2xl rounded-bl-md bg-bubble px-4 py-3">
          <p className="mb-1 text-xs text-faint">Client · {i === 0 ? "first message" : p.label.replace(/^Reply/, "reply")}</p>
          <div className="whitespace-pre-wrap break-words text-[15px] leading-[1.85] text-ink">
            <Highlighted segments={clipSegments(segments, p.start, p.end)} selected={props.selected} onSelect={props.onSelect} />
          </div>
        </article>
      ))}
    </div>
  );
}

export function Legend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-soft">
      <span className="inline-flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-ok-bg ring-1 ring-ok-line" /> Confirmed</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-ask-bg ring-1 ring-ask-line" /> Needs clarifying</span>
      <span className="inline-flex items-center gap-1.5"><span className="text-ask-fg underline decoration-[#d97706] decoration-wavy decoration-2 underline-offset-2">abc</span> Vague word</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// "Add the client's reply"
// ---------------------------------------------------------------------------
export function ReplyDrawer({ onSubmit, busy }: { onSubmit: (text: string) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} disabled={busy}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong px-4 py-3.5 text-[15px] font-medium text-accent hover:border-accent hover:bg-accent-soft/50 disabled:opacity-60">
        <Icon name="plus" /> Add the client&apos;s reply
      </button>
    );
  }
  return (
    <form className="rounded-2xl border border-line-strong bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() === "") { setError("Paste the client's reply first."); return; }
        onSubmit(text); setText(""); setOpen(false); setError(null);
      }}>
      <label htmlFor="client-reply" className="text-sm font-semibold text-ink">Client&apos;s reply</label>
      <p className="mb-2 text-xs text-soft">It&apos;s added to the conversation and everything is checked again. Your edits and confirmations are kept.</p>
      <textarea id="client-reply" value={text} autoFocus rows={5}
        onChange={(e) => { setText(e.target.value); setError(null); }}
        placeholder="Budget is ₹60,000 and we'd like to launch on 1 March 2027."
        className="w-full resize-y rounded-xl border border-line-strong p-3 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15" />
      {error && <p role="alert" className="mt-1 text-xs text-must">{error}</p>}
      <div className="mt-2 flex gap-2">
        <Button type="submit" variant="primary" size="sm" icon="check" disabled={busy}>Update results</Button>
        <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setError(null); }}>Cancel</Button>
      </div>
    </form>
  );
}
