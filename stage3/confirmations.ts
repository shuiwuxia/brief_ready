import { CATEGORIES, STANDARD_DECISIONS } from "./constants";
import { isRecord } from "./items";
import { normalizeQuote } from "./normalize";
import type { ConfirmationTarget, UserConfirmation, VerifiedItem } from "./types";

const MAX_NOTE = 300;

/** Defensive copy: drops malformed entries (this data comes from the browser's storage). */
export function cleanConfirmations(raw: unknown): UserConfirmation[] {
  if (!Array.isArray(raw)) return [];
  const out: UserConfirmation[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.note !== "string" || !isRecord(entry.target)) continue;
    const note = entry.note.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE);
    const target = cleanTarget(entry.target);
    if (note !== "" && target !== null) out.push({ target, note });
  }
  return out;
}

function cleanTarget(t: Record<string, unknown>): ConfirmationTarget | null {
  if (t.kind === "decision") {
    const decision = STANDARD_DECISIONS.find((d) => d.id === t.decisionId);
    return decision ? { kind: "decision", decisionId: decision.id } : null;
  }
  if (t.kind === "quote" && typeof t.quote === "string" && t.quote.trim() !== "") {
    const category = CATEGORIES.find((c) => c === t.category);
    return category ? { kind: "quote", category, quote: t.quote } : null;
  }
  return null;
}

/** Stable key for a target, used by the UI to find, replace or undo a confirmation. */
export function targetKey(t: ConfirmationTarget): string {
  return t.kind === "decision" ? `decision:${t.decisionId}` : `quote:${t.category}:${normalizeQuote(t.quote)}`;
}

/** The target a person would confirm for this item: its decision if it has one, else its quote. */
export function targetForItem(item: VerifiedItem): ConfirmationTarget | null {
  const decision = STANDARD_DECISIONS.find((d) => d.id === item.decisionId);
  if (decision) return { kind: "decision", decisionId: decision.id };
  if (item.quote !== null) return { kind: "quote", category: item.category, quote: item.quote };
  return null;
}

function matches(item: VerifiedItem, t: ConfirmationTarget, settledByQuote: ReadonlySet<string>): boolean {
  if (item.status === "confirmed") return false;
  // The client's own verified words win over a note the person wrote earlier.
  if (t.kind === "decision") return item.decisionId === t.decisionId && !settledByQuote.has(t.decisionId);
  return item.category === t.category && item.quote !== null && normalizeQuote(item.quote) === normalizeQuote(t.quote);
}

/** Confirmations that no longer apply, e.g. because the client's reply now states it in writing. */
export function inactiveConfirmations(raw: unknown, items: readonly VerifiedItem[]): UserConfirmation[] {
  const applied = new Set(items.filter((i) => i.confirmedByUser !== undefined)
    .map((i) => targetForItem(i)).filter((t): t is ConfirmationTarget => t !== null).map(targetKey));
  return cleanConfirmations(raw).filter((c) => !applied.has(targetKey(c.target)));
}

/**
 * Apply what a person confirmed. Each confirmation turns the FIRST matching unconfirmed item into
 * a confirmed one whose statement is the person's note. A decision that is already settled by a
 * verified quote is left alone. Later confirmations for the same target replace earlier ones.
 */
export function applyUserConfirmations(items: readonly VerifiedItem[], raw: unknown): VerifiedItem[] {
  const latest = new Map<string, UserConfirmation>();
  for (const c of cleanConfirmations(raw)) latest.set(targetKey(c.target), c);

  const out = items.map((i) => ({ ...i }));
  const settledByQuote = new Set(out.filter((i) => i.status === "confirmed" && i.decisionId !== null).map((i) => String(i.decisionId)));
  for (const c of latest.values()) {
    const item = out.find((i) => matches(i, c.target, settledByQuote));
    if (item === undefined) continue;
    item.status = "confirmed";
    item.statement = c.note;
    item.confirmedByUser = { note: c.note };
  }
  return out;
}
