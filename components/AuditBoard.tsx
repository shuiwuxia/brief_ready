"use client";
// The Overview tab: scope map (16 standard decisions as tiles), what the client asked for,
// vague words, and the fact-check note.
import { useEffect, useRef, useState } from "react";
import type { AuditResult, ConfirmationTarget, DecisionState, Priority, VerifiedItem } from "../stage3/types";
import { STANDARD_DECISIONS } from "../stage3/constants";
import { targetForItem } from "../stage3/confirmations";
import { CATEGORY, DECISION_SHORT, PRIORITY_ROW, STATUS, VAGUE_CATEGORY, downgradeText, rejectedReason } from "../lib/labels";
import type { MarkRef } from "../lib/highlight";
import { ConfirmForm, notePlaceholder } from "./ConfirmForm";
import { Button, Icon, STATUS_STYLE, StatusBadge, type IconName } from "./ui";

type Actions = {
  onShowItem: (id: string) => void;
  onConfirm: (t: ConfirmationTarget, note: string) => void;
  onUndo: (t: ConfirmationTarget) => void;
};

const STATE_STYLE: Record<DecisionState["state"], { cls: string; icon: IconName; word: string }> = {
  settled: { cls: "bg-ok-bg text-ok-fg border-transparent", icon: "check", word: "Confirmed" },
  unclear: { cls: "bg-ask-bg text-ask-fg border-transparent", icon: "question", word: "Needs clarifying" },
  missing: { cls: "bg-gap-bg text-gap-fg border-gap-line border-dashed", icon: "minus", word: "Not mentioned" },
};

function explanation(item: VerifiedItem): string | null {
  if (item.confirmedByUser) return null;
  if (item.status === "unclear") return downgradeText(item.downgradeReason) ?? (item.reason || STATUS.unclear.hint);
  if (item.status === "missing") return item.source === "system" ? "The message doesn't say." : item.reason || "The message doesn't say.";
  return null;
}

/** Quote, explanation and the confirm / undo action for one item. Shared by tiles and rows. */
function ItemDetail({ item, ...a }: { item: VerifiedItem } & Actions) {
  const [confirming, setConfirming] = useState(false);
  const target = targetForItem(item);
  const why = explanation(item);
  return (
    <div className="space-y-2">
      {item.quote !== null && (
        <div className="rounded-xl bg-bubble px-3 py-2">
          <p className="text-sm italic text-ink">&ldquo;{item.quote.replace(/\s+/g, " ")}&rdquo;</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1 font-medium text-ok-fg"><Icon name="shield" className="h-3.5 w-3.5" /> Found in the client&apos;s message</span>
            {item.occurrences > 1 && <span className="text-faint">appears {item.occurrences} times</span>}
            <button type="button" onClick={() => a.onShowItem(item.id)} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
              <Icon name="eye" className="h-3.5 w-3.5" /> Show in message
            </button>
          </p>
        </div>
      )}
      {why && <p className="text-sm text-soft">{why}</p>}
      {item.confirmedByUser && <p className="text-xs text-faint">You confirmed this. It was &ldquo;{STATUS[item.originalStatus].label.toLowerCase()}&rdquo; before.</p>}
      {target && item.status !== "confirmed" && !confirming && (
        <Button size="sm" icon="check" onClick={() => setConfirming(true)}>Mark confirmed</Button>
      )}
      {target && confirming && (
        <ConfirmForm initial="" placeholder={notePlaceholder(item.decisionId)}
          onSave={(note) => { a.onConfirm(target, note); setConfirming(false); }} onCancel={() => setConfirming(false)} />
      )}
      {target && item.confirmedByUser && (
        <Button size="sm" variant="ghost" icon="arrowLeft" onClick={() => a.onUndo(target)}>Undo confirmation</Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Scope map
// ---------------------------------------------------------------------------
function TileDetail({ decision, audit, ...a }: { decision: DecisionState; audit: AuditResult } & Actions) {
  const info = STANDARD_DECISIONS.find((d) => d.id === decision.id);
  const items = audit.items.filter((i) => i.decisionId === decision.id);
  // Show the items that explain the state first (confirmed, then unclear, then missing).
  const order = { confirmed: 0, unclear: 1, missing: 2 } as const;
  const sorted = [...items].sort((x, y) => order[x.status] - order[y.status]);
  const lead = sorted[0];
  return (
    <div className="mt-3 rounded-2xl border border-line bg-paper/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-ink">{info?.label ?? decision.label}</p>
        <span className="text-sm text-soft">{info?.description}</span>
        <span className={`ml-auto inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${STATE_STYLE[decision.state].cls}`}>
          <Icon name={STATE_STYLE[decision.state].icon} className="h-3 w-3" />
          {lead?.confirmedByUser ? "Confirmed by you" : STATE_STYLE[decision.state].word}
        </span>
      </div>
      {lead && (
        <div className="mt-3">
          {lead.source === "llm" && <p className="mb-2 text-[15px] text-ink">{lead.statement}</p>}
          {lead.confirmedByUser && lead.source === "system" && <p className="mb-2 text-[15px] text-ink">{lead.statement}</p>}
          <ItemDetail item={lead} {...a} />
        </div>
      )}
      {sorted.length > 1 && (
        <p className="mt-3 text-xs text-faint">{sorted.length - 1} more {sorted.length - 1 === 1 ? "point mentions" : "points mention"} this. See &ldquo;What the client asked for&rdquo;.</p>
      )}
    </div>
  );
}

function ScopeMap({ audit, open, setOpen, ...a }: {
  audit: AuditResult; open: string | null; setOpen: (id: string | null) => void;
} & Actions) {
  const rows: Priority[] = ["blocker", "scope", "detail"];
  const selected = audit.decisions.find((d) => d.id === open) ?? null;
  return (
    <section aria-labelledby="scope-map" className="rounded-3xl border border-line bg-white p-5">
      <h2 id="scope-map" className="text-lg font-semibold tracking-tight text-ink">Scope map</h2>
      <p className="mb-3 text-sm text-soft">The 16 things every project needs settled.</p>
      {rows.map((p) => {
        const decisions = audit.decisions.filter((d) => d.priority === p);
        return (
          <div key={p} className="mb-3">
            <p className={`mb-1.5 text-sm ${p === "blocker" ? "font-medium text-must" : "text-faint"}`}>{PRIORITY_ROW[p]}</p>
            <div className={`grid grid-cols-2 gap-2 sm:grid-cols-4 ${p === "scope" ? "xl:grid-cols-5" : ""}`}>
              {decisions.map((d) => {
                const s = STATE_STYLE[d.state];
                const active = open === d.id;
                const byUser = audit.items.some((i) => i.decisionId === d.id && i.confirmedByUser);
                return (
                  <button key={d.id} type="button" aria-expanded={active} onClick={() => setOpen(active ? null : d.id)}
                    title={`${DECISION_SHORT[d.id]}: ${byUser ? "confirmed by you" : s.word.toLowerCase()}`}
                    className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[15px] font-medium transition ${s.cls} ${active ? "outline-2 outline-offset-2 outline-accent" : "hover:brightness-[0.97]"}`}>
                    <Icon name={s.icon} className="h-4 w-4 shrink-0" />
                    <span className="truncate">{DECISION_SHORT[d.id]}</span>
                  </button>
                );
              })}
            </div>
            {selected && selected.priority === p && <TileDetail decision={selected} audit={audit} {...a} />}
          </div>
        );
      })}
      <p className="text-xs text-faint">Click a tile to see the quote or mark it confirmed.</p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// What the client asked for
// ---------------------------------------------------------------------------
function AskedRow({ item, expanded, selected, scrollKey, onToggle, ...a }: {
  item: VerifiedItem; expanded: boolean; selected: boolean; scrollKey: number; onToggle: () => void;
} & Actions) {
  const ref = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (selected && scrollKey > 0) ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selected, scrollKey]);
  const s = STATUS_STYLE[item.status];
  const short = item.status === "confirmed" && item.quote ? `“${item.quote.replace(/\s+/g, " ")}”`
    : item.status === "unclear" ? (item.downgradeReason?.startsWith("Contains the vague") ? "vague word" : "needs clarifying") : "not mentioned";
  return (
    <li ref={ref} className={`border-b border-line last:border-b-0 ${selected ? "rounded-xl bg-accent-soft/40 outline-2 outline-accent" : ""}`}>
      <button type="button" aria-expanded={expanded} onClick={onToggle}
        className="flex w-full items-center gap-3 px-2 py-3 text-left hover:bg-paper/60">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] text-ink">{item.statement}</span>
          <span className="block text-xs text-faint">{CATEGORY[item.category]}</span>
        </span>
        <span className={`inline-flex max-w-[45%] items-center gap-1 truncate text-sm ${item.status === "confirmed" ? "text-ok-fg" : item.status === "unclear" ? "text-ask-fg" : "text-gap-fg"}`}>
          <Icon name={s.icon} className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{item.confirmedByUser ? "confirmed by you" : short}</span>
        </span>
        <Icon name="chevron" className={`h-4 w-4 shrink-0 text-faint transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>
      {expanded && (
        <div className="px-2 pb-4">
          <div className="mb-2"><StatusBadge status={item.status} byUser={item.confirmedByUser !== undefined} /></div>
          <ItemDetail item={item} {...a} />
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------
// The tab
// ---------------------------------------------------------------------------
export function AuditBoard(props: {
  audit: AuditResult; selected: MarkRef | null; scrollKey: number; onShowVague: (index: number) => void;
} & Actions) {
  const { audit } = props;
  const [openTile, setOpenTile] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showRemoved, setShowRemoved] = useState(false);
  const asked = audit.items.filter((i) => i.source === "llm");
  const actions: Actions = { onShowItem: props.onShowItem, onConfirm: props.onConfirm, onUndo: props.onUndo };

  // A click on a highlight in the message opens the matching row.
  useEffect(() => {
    const sel = props.selected;
    if (sel?.type === "item") setExpanded((prev) => (prev.has(sel.id) ? prev : new Set(prev).add(sel.id)));
  }, [props.selected, props.scrollKey]);

  const toggle = (id: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <div className="space-y-4">
      <ScopeMap audit={audit} open={openTile} setOpen={setOpenTile} {...actions} />

      <section aria-labelledby="asked" className="rounded-3xl border border-line bg-white p-5">
        <h2 id="asked" className="text-lg font-semibold tracking-tight text-ink">What the client asked for</h2>
        <p className="mb-2 text-sm text-soft">Every point, with the client&apos;s own words as proof. Click a row for details.</p>
        {asked.length === 0 ? (
          <p className="rounded-xl bg-bubble p-4 text-sm text-soft">No specific points were found in the message.</p>
        ) : (
          <ul>
            {asked.map((item) => (
              <AskedRow key={item.id} item={item} expanded={expanded.has(item.id)} scrollKey={props.scrollKey}
                selected={props.selected?.type === "item" && props.selected.id === item.id}
                onToggle={() => toggle(item.id)} {...actions} />
            ))}
          </ul>
        )}

        {audit.rejected.length > 0 && (
          <div className="mt-2 border-t border-line pt-3">
            <button type="button" aria-expanded={showRemoved} onClick={() => setShowRemoved((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-2 text-left">
              <span className="inline-flex items-center gap-2 text-[15px] text-soft">
                <Icon name="shield" className="h-4 w-4 text-ok-fg" />
                {audit.rejected.length} AI {audit.rejected.length === 1 ? "claim" : "claims"} removed by the fact-check
              </span>
              <span className="text-[15px] font-medium text-accent">{showRemoved ? "Hide" : "View"}</span>
            </button>
            {showRemoved && (
              <div className="mt-3 px-2">
                <p className="mb-2 text-sm text-soft">The AI suggested these, but the client never wrote them, so they were kept out of your brief.</p>
                <ul className="space-y-2">
                  {audit.rejected.map((r) => (
                    <li key={`${r.kind}-${r.index}`} className="rounded-xl bg-bubble p-3 text-sm">
                      <p className="font-medium text-ink line-through decoration-faint">{r.statement || r.claimedQuote || "Unnamed point"}</p>
                      {r.claimedQuote && r.claimedQuote !== r.statement && <p className="mt-0.5 italic text-soft">Claimed quote: &ldquo;{r.claimedQuote}&rdquo;</p>}
                      <p className="mt-1 text-xs text-faint">{rejectedReason(r.code)}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {audit.vagueTerms.length > 0 && (
        <section aria-labelledby="vague" className="rounded-3xl border border-line bg-white p-5">
          <h2 id="vague" className="text-lg font-semibold tracking-tight text-ink">Vague words</h2>
          <p className="mb-3 text-sm text-soft">Words that mean different things to different people. Click one to see it in the message.</p>
          <ul className="flex flex-wrap gap-2">
            {audit.vagueTerms.map((v, i) => {
              const on = props.selected?.type === "vague" && props.selected.index === i;
              return (
                <li key={`${v.start}-${v.end}`}>
                  <button type="button" onClick={() => props.onShowVague(i)} title={v.reason}
                    className={`rounded-xl border px-3 py-1.5 text-left text-sm transition ${on ? "border-accent bg-accent-soft/50 outline-2 outline-accent" : "border-ask-line bg-white hover:bg-ask-bg/50"}`}>
                    <span className="font-medium text-ask-fg">&ldquo;{v.term}&rdquo;</span>
                    <span className="ml-2 text-xs text-faint">{VAGUE_CATEGORY[v.category] ?? "Vague word"}</span>
                    {on && <span className="mt-1 block max-w-xs text-xs text-soft">{v.reason}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
