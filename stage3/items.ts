import {
  ALL_DECISION_IDS, CATEGORIES, CATEGORY_PREFIX, MISSING_REASON, STANDARD_DECISIONS, STATUSES,
} from "./constants";
import type { QuoteVerifier } from "./verifyQuotes";
import type {
  Category, CleanPreScan, DecisionId, DecisionState, RejectedItem, ResolvedOptions, Span, Status,
  VerifiedItem,
} from "./types";

// ---------------------------------------------------------------------------
// Small type guards (the LLM output is untrusted even after Zod)
// ---------------------------------------------------------------------------

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asCategory(value: unknown): Category | null {
  return CATEGORIES.find((c) => c === value) ?? null;
}

export function asStatus(value: unknown): Status | null {
  return STATUSES.find((s) => s === value) ?? null;
}

export function asDecisionId(value: unknown): DecisionId | null {
  return ALL_DECISION_IDS.find((d) => d === value) ?? null;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function overlaps(start: number, end: number, span: { start: number; end: number }): boolean {
  return start < span.end && span.start < end;
}

// ---------------------------------------------------------------------------
// Verification of one LLM item
// ---------------------------------------------------------------------------

/** An LLM item that passed verification, before ids are assigned. */
export interface PendingItem {
  inputIndex: number;
  category: Category;
  statement: string;
  status: Status;
  originalStatus: Status;
  quote: string | null;
  start: number | null;
  end: number | null;
  occurrences: number;
  reason: string;
  downgradeReason?: string;
  decisionId: DecisionId | null;
}

type ItemOutcome = { ok: true; item: PendingItem } | { ok: false; rejection: RejectedItem };

function reject(
  index: number, raw: Record<string, unknown> | null, code: string, message: string,
): ItemOutcome {
  const claimedQuote = raw !== null && typeof raw.quote === "string" ? raw.quote : null;
  return {
    ok: false,
    rejection: {
      index, kind: "item",
      statement: raw === null ? "" : asText(raw.statement),
      claimedStatus: raw === null ? null : asStatus(raw.status),
      claimedQuote, code, message,
    },
  };
}

function hasNonEmptyQuote(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  return typeof value !== "string" || value.trim() !== "";
}

export function verifyLlmItem(raw: unknown, index: number, verify: QuoteVerifier): ItemOutcome {
  if (!isRecord(raw)) return reject(index, null, "INVALID_ITEM", "This entry is not a valid item.");

  const category = asCategory(raw.category);
  const status = asStatus(raw.status);
  const statement = asText(raw.statement).trim();
  if (category === null) return reject(index, raw, "INVALID_ITEM", "This item has an unknown category.");
  if (status === null) return reject(index, raw, "INVALID_ITEM", "This item has an unknown status.");
  if (statement === "") return reject(index, raw, "INVALID_ITEM", "This item has no statement.");

  const base = {
    inputIndex: index, category, statement, status, originalStatus: status,
    reason: asText(raw.reason), decisionId: asDecisionId(raw.decisionId),
  };

  if (status === "missing") {
    if (hasNonEmptyQuote(raw.quote)) {
      return reject(index, raw, "INVALID_STATUS_QUOTE_COMBO",
        "This item is marked Missing but carries a quote. Missing means the client never mentioned it, so it cannot have a quote.");
    }
    return { ok: true, item: { ...base, quote: null, start: null, end: null, occurrences: 0 } };
  }

  const check = verify(raw.quote);
  if (!check.ok) return reject(index, raw, check.code, check.message);

  return {
    ok: true,
    item: {
      ...base, quote: check.passage, start: check.start, end: check.end, occurrences: check.occurrences,
    },
  };
}

// ---------------------------------------------------------------------------
// Automatic downgrades (confirmed items only; the first rule that fires wins)
// ---------------------------------------------------------------------------

function vagueTermsInside(item: PendingItem, preScan: CleanPreScan, originalText: string): string[] {
  if (item.start === null || item.end === null) return [];
  const { start, end } = item;
  const terms = preScan.matches
    .filter((m) => overlaps(start, end, m))
    .map((m) => originalText.slice(m.start, m.end));
  return [...new Set(terms)];
}

function overlapsAny(item: PendingItem, spans: readonly Span[]): boolean {
  if (item.start === null || item.end === null) return false;
  const { start, end } = item;
  return spans.some((s) => overlaps(start, end, s));
}

function overlapping(item: PendingItem, spans: readonly Span[]): Span[] {
  if (item.start === null || item.end === null) return [];
  const { start, end } = item;
  return spans.filter((s) => overlaps(start, end, s));
}

const MONTH_RE = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;
const NUMERIC_DATE_RE = /\d{1,4}[/.-]\d{1,2}(?:[/.-]\d{1,4})?/;

/**
 * Stage 1 also reports relative deadlines ("by Friday", "in 2 weeks", "Q3") as dates, which is
 * right for highlighting but not enough to SETTLE a deadline: they depend on when the message
 * was sent. Only a calendar date (a number with a month name, or a numeric date) counts here.
 */
export function isCalendarDate(text: string): boolean {
  return /\d/.test(text) && (MONTH_RE.test(text) || NUMERIC_DATE_RE.test(text));
}

function dateDowngradeReason(item: PendingItem, preScan: CleanPreScan, originalText: string): string | null {
  const hits = overlapping(item, preScan.dates);
  if (hits.some((s) => isCalendarDate(originalText.slice(s.start, s.end)))) return null;
  const relative = hits[0];
  return relative === undefined
    ? "No explicit date given"
    : `"${originalText.slice(relative.start, relative.end)}" is a relative date, not a calendar date`;
}

/** Digit runs in the statement that the quote does not contain (e.g. an invented "£5,000" or "March 3"). */
function numbersNotInQuote(item: PendingItem): string[] {
  const quoteDigits = (item.quote ?? "").replace(/[^\p{Nd}]+/gu, " ");
  const quoteNumbers = new Set(quoteDigits.split(" ").filter(Boolean));
  const statementNumbers = item.statement.replace(/[^\p{Nd}]+/gu, " ").split(" ").filter(Boolean);
  return statementNumbers.filter((n) => !quoteNumbers.has(n));
}

function quoteList(terms: string[]): string {
  return terms.map((t) => `"${t}"`).join(", ");
}

function downgradeReasonFor(
  item: PendingItem, preScan: CleanPreScan, options: ResolvedOptions, originalText: string,
): string | null {
  if (options.downgradeOnVague) {
    const vague = vagueTermsInside(item, preScan, originalText);
    if (vague.length > 0) {
      return `Contains the vague ${vague.length === 1 ? "term" : "terms"} ${quoteList(vague)}`;
    }
  }
  const needsDate = item.category === "date" || item.decisionId === "deadline";
  if (needsDate) {
    const reason = dateDowngradeReason(item, preScan, originalText);
    if (reason !== null) return reason;
  }
  if (item.decisionId === "budget" && !overlapsAny(item, preScan.money)) return "No explicit amount given";
  const invented = numbersNotInQuote(item);
  if (invented.length > 0) {
    return `The statement mentions ${quoteList(invented)}, which the quoted text does not contain`;
  }
  return null;
}

export function applyDowngrades(
  item: PendingItem, preScan: CleanPreScan, options: ResolvedOptions, originalText: string,
): PendingItem {
  if (item.status !== "confirmed") return item;
  const reason = downgradeReasonFor(item, preScan, options, originalText);
  if (reason === null) return item;
  return { ...item, status: "unclear", downgradeReason: reason };
}

// ---------------------------------------------------------------------------
// Ids, system-created Missing items and decision states
// ---------------------------------------------------------------------------

class IdCounter {
  private readonly counts = new Map<Category, number>();
  next(category: Category): string {
    const n = (this.counts.get(category) ?? 0) + 1;
    this.counts.set(category, n);
    return `${CATEGORY_PREFIX[category]}${n}`;
  }
}

function withId(item: PendingItem, id: string): VerifiedItem {
  const out: VerifiedItem = {
    id, category: item.category, statement: item.statement, status: item.status,
    originalStatus: item.originalStatus, quote: item.quote, start: item.start, end: item.end,
    occurrences: item.occurrences, reason: item.reason, decisionId: item.decisionId, source: "llm",
  };
  if (item.downgradeReason !== undefined) out.downgradeReason = item.downgradeReason;
  return out;
}

/**
 * Give LLM items ids in input order, then add one system Missing item for every standard
 * decision that no surviving item references.
 */
export function finalizeItems(pending: readonly PendingItem[]): VerifiedItem[] {
  const ids = new IdCounter();
  const items = pending.map((p) => withId(p, ids.next(p.category)));
  const referenced = new Set(items.map((i) => i.decisionId));

  for (const decision of STANDARD_DECISIONS) {
    if (referenced.has(decision.id)) continue;
    items.push({
      id: ids.next(decision.defaultCategory),
      category: decision.defaultCategory,
      statement: decision.missingStatement,
      status: "missing", originalStatus: "missing",
      quote: null, start: null, end: null, occurrences: 0,
      reason: MISSING_REASON, decisionId: decision.id, source: "system",
    });
  }
  return items;
}

export function computeDecisionStates(items: readonly VerifiedItem[]): DecisionState[] {
  return STANDARD_DECISIONS.map((decision) => {
    const related = items.filter((i) => i.decisionId === decision.id);
    const confirmed = related.filter((i) => i.status === "confirmed");
    const unclear = related.filter((i) => i.status === "unclear");
    const base = { id: decision.id, label: decision.label, priority: decision.priority };
    if (confirmed.length > 0) return { ...base, state: "settled", itemIds: confirmed.map((i) => i.id) };
    if (unclear.length > 0) return { ...base, state: "unclear", itemIds: unclear.map((i) => i.id) };
    return { ...base, state: "missing", itemIds: related.map((i) => i.id) };
  });
}
