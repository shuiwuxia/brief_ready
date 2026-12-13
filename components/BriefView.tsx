"use client";
import { useState } from "react";
import type { AuditResult, ConfirmationTarget, VerifiedItem } from "../stage3/types";
import { STANDARD_DECISIONS } from "../stage3/constants";
import { targetForItem } from "../stage3/confirmations";
import { PRIORITY } from "../lib/labels";
import { briefLineText, briefMarkdown } from "../lib/format";
import { fileNameFor, tasksCsv } from "../lib/exports";
import { itemKey } from "../lib/session";
import { ConfirmForm, notePlaceholder } from "./ConfirmForm";
import { Button, Icon, Tag, copyText, downloadText } from "./ui";

function EditableLine({ item, edits, onEdit }: {
  item: VerifiedItem; edits: Record<string, string>; onEdit: (key: string, text: string | null) => void;
}) {
  const key = itemKey(item);
  const text = briefLineText(item, edits);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const edited = edits[key] !== undefined;

  if (editing) {
    return (
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => {
        e.preventDefault();
        const t = draft.trim();
        onEdit(key, t === "" || t === item.statement ? null : t);
        setEditing(false);
      }}>
        <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={300} aria-label="Edit this line"
          className="flex-1 rounded-lg border border-line-strong px-3 py-1.5 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15" />
        <div className="flex gap-1">
          <Button type="submit" size="sm" variant="primary">Save</Button>
          <Button size="sm" variant="ghost" onClick={() => { setDraft(text); setEditing(false); }}>Cancel</Button>
        </div>
      </form>
    );
  }
  return (
    <div className="group flex items-start gap-2">
      <span className="flex-1 text-[15px] text-ink">{text}</span>
      <button type="button" onClick={() => { setDraft(text); setEditing(true); }} aria-label={`Edit "${text}"`}
        className="rounded-lg p-1.5 text-faint hover:bg-bubble hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
        <Icon name="edit" className="h-3.5 w-3.5" />
      </button>
      {edited && (
        <button type="button" onClick={() => onEdit(key, null)} className="rounded px-1 text-xs text-soft hover:text-ink" title="Go back to the original wording">
          Reset
        </button>
      )}
    </div>
  );
}

function OpenDecision({ id, label, state, onConfirm }: {
  id: string; label: string; state: "unclear" | "missing"; onConfirm: (t: ConfirmationTarget, note: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const decision = STANDARD_DECISIONS.find((d) => d.id === id);
  if (!decision) return null;
  return (
    <li className="rounded-xl border border-dashed border-gap-line bg-white px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-ink">{label}</span>
        <span className="inline-flex items-center gap-1 rounded-md bg-gap-bg px-1.5 py-0.5 text-[11px] font-medium text-gap-fg"><Icon name="lock" className="h-3 w-3" /> To be confirmed</span>
        {decision.priority === "blocker" && <Tag tone="red">{PRIORITY.blocker.label}</Tag>}
        {state === "unclear" && <Tag tone="amber">Mentioned vaguely</Tag>}
        {!open && <button type="button" onClick={() => setOpen(true)} className="ml-auto text-sm font-medium text-accent hover:underline">Mark confirmed</button>}
      </div>
      {open && (
        <ConfirmForm initial="" placeholder={notePlaceholder(id)}
          onSave={(note) => { onConfirm({ kind: "decision", decisionId: decision.id }, note); setOpen(false); }} onCancel={() => setOpen(false)} />
      )}
    </li>
  );
}

export function BriefView(props: {
  audit: AuditResult; title: string; edits: Record<string, string>; done: Record<string, boolean>;
  onEdit: (key: string, text: string | null) => void; onToggleDone: (key: string) => void;
  onConfirm: (t: ConfirmationTarget, note: string) => void; onNotify: (message: string) => void;
}) {
  const { audit } = props;
  const byId = new Map(audit.items.map((i) => [i.id, i]));
  const markdown = () => briefMarkdown(audit, props.edits, props.done, `Brief: ${props.title}`);
  const waiting = audit.checklist.open.map((o) => byId.get(o.itemId)).filter((i): i is VerifiedItem => i !== undefined);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="primary" icon="copy" onClick={async () => props.onNotify(await copyText(markdown()) ? "Brief copied as Markdown" : "Couldn't copy. Try Download instead.")}>Copy brief</Button>
        <Button icon="download" onClick={() => { window.print(); }}>Save as PDF</Button>
        <Button icon="download" onClick={() => { downloadText(fileNameFor(props.title, "md"), markdown()); props.onNotify("Brief downloaded"); }}>Download .md</Button>
        <Button icon="download" disabled={audit.checklist.tasks.length === 0}
          onClick={() => { downloadText(fileNameFor(props.title + " tasks", "csv"), tasksCsv(audit, props.edits, props.done, props.title), "text/csv"); props.onNotify("Task list downloaded"); }}>Tasks .csv</Button>
      </div>
      <p className="text-xs text-faint print:hidden">
        &ldquo;Save as PDF&rdquo; opens your browser&apos;s print window; choose &ldquo;Save as PDF&rdquo; there. The .md file imports into Notion (Import, then Text &amp; Markdown). The .csv imports into Jira or Linear, or opens in a spreadsheet. These are files you import yourself, not live connections.
      </p>
      <article aria-label="Project brief" className="print-area space-y-6 rounded-3xl border border-line bg-white p-6 sm:p-8">
      <header className="border-b border-line pb-4">
        <p className="text-xs uppercase tracking-wider text-faint">Project brief</p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">{props.title}</h2>
        <p className="mt-2 flex items-start gap-2 text-sm text-soft">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          Only details the client confirmed appear here. Everything else stays &ldquo;to be confirmed&rdquo; until it&apos;s confirmed. Click the pencil to reword a line.
        </p>
      </header>

      {audit.brief.sections.map((s) => (
        <section key={s.title}>
          <h2 className="mb-2 text-base font-semibold text-ink">{s.title}</h2>
          {s.toBeConfirmed ? (
            <p className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gap-line bg-gap-bg px-2.5 py-1 text-sm text-gap-fg">
              <Icon name="lock" className="h-3.5 w-3.5" /> To be confirmed
            </p>
          ) : (
            <ul className="space-y-2">
              {s.bullets.map((b) => {
                const item = byId.get(b.itemId);
                if (!item) return null;
                return (
                  <li key={b.itemId} className="rounded-xl border border-line bg-white px-3 py-2.5">
                    <EditableLine item={item} edits={props.edits} onEdit={props.onEdit} />
                    <p className="mt-0.5 text-xs text-faint">
                      {b.byUser ? <span className="font-medium text-ok-fg">Confirmed by you</span>
                        : <>Client wrote: <span className="italic">&ldquo;{b.quote.replace(/\s+/g, " ")}&rdquo;</span></>}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}

      <section>
        <h2 className="mb-2 text-base font-semibold text-ink">Open decisions</h2>
        {audit.brief.openDecisions.length === 0
          ? <p className="text-sm text-ok-fg">All standard decisions are settled.</p>
          : <ul className="space-y-2 text-sm">{audit.brief.openDecisions.map((d) => <OpenDecision key={d.id} {...d} onConfirm={props.onConfirm} />)}</ul>}
      </section>

      <section className="border-t border-line pt-6">
        <h2 className="mb-1 text-lg font-semibold tracking-tight text-ink">Checklist</h2>
        <p className="mb-3 text-sm text-soft">One task for each confirmed deliverable, feature and responsibility. Ticks are saved.</p>
        {audit.checklist.tasks.length === 0 ? <p className="text-sm text-soft">No confirmed tasks yet.</p> : (
          <ul className="space-y-1.5">
            {audit.checklist.tasks.map((t) => {
              const item = byId.get(t.itemId);
              if (!item) return null;
              const key = itemKey(item);
              return (
                <li key={t.id}>
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-bubble">
                    <input type="checkbox" checked={props.done[key] === true} onChange={() => props.onToggleDone(key)} className="mt-1 h-4 w-4 accent-accent" />
                    <span className={`text-sm ${props.done[key] ? "text-faint line-through" : "text-ink"}`}>{briefLineText(item, props.edits)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {waiting.length > 0 && (
          <>
            <h3 className="mb-2 mt-5 text-sm font-semibold text-ink">Waiting on the client ({waiting.length})</h3>
            <ul className="space-y-1.5">
              {waiting.map((item) => (
                <li key={item.id} className="flex items-start gap-2.5 px-2 py-1 text-sm text-soft">
                  <Icon name={item.status === "unclear" ? "question" : "minus"} className={`mt-0.5 h-4 w-4 shrink-0 ${item.status === "unclear" ? "text-ask-fg" : "text-gap-line"}`} />
                  <span>{item.statement}</span>
                  {targetForItem(item) === null && <span className="text-xs text-faint">(ask the client)</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      </article>
    </div>
  );
}
