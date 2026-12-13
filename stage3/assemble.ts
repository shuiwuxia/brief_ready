import { DEFAULT_MAX_QUESTIONS, VAGUE_CATEGORIES } from "./constants";
import { buildBrief } from "./buildBrief";
import { buildChecklist } from "./buildChecklist";
import { buildQuestions } from "./buildQuestions";
import {
  applyDowngrades, computeDecisionStates, finalizeItems, isRecord, verifyLlmItem, type PendingItem,
} from "./items";
import { applyUserConfirmations } from "./confirmations";
import { computeReadiness } from "./readiness";
import { mergeVagueTerms } from "./vagueTerms";
import { createQuoteVerifier } from "./verifyQuotes";
import type {
  AssembleInput, AuditResult, AuditStats, CleanPreScan, PreScanMatch, RejectedItem, ResolvedOptions,
  Span, VerifiedItem,
} from "./types";

// ---------------------------------------------------------------------------
// Defensive input cleaning (never throw)
// ---------------------------------------------------------------------------

function arrayOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function resolveOptions(options: unknown): ResolvedOptions {
  const o = isRecord(options) ? options : {};
  const max = o.maxQuestions;
  return {
    maxQuestions: typeof max === "number" && Number.isInteger(max) && max >= 0 ? max : DEFAULT_MAX_QUESTIONS,
    downgradeOnVague: typeof o.downgradeOnVague === "boolean" ? o.downgradeOnVague : true,
  };
}

/** A [start, end) range that fits inside the original text, or null. */
function validRange(start: unknown, end: unknown, length: number): { start: number; end: number } | null {
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  return start >= 0 && start < end && end <= length ? { start, end } : null;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function cleanSpans(value: unknown, length: number): Span[] {
  const out: Span[] = [];
  for (const s of arrayOf(value)) {
    const range = isRecord(s) ? validRange(s.start, s.end, length) : null;
    if (isRecord(s) && range !== null) out.push({ text: str(s.text), ...range });
  }
  return out;
}

function cleanMatch(m: unknown, length: number): PreScanMatch | null {
  if (!isRecord(m)) return null;
  const range = validRange(m.start, m.end, length);
  const category = VAGUE_CATEGORIES.find((c) => c === m.category);
  if (range === null || category === undefined) return null;
  return {
    entryId: str(m.entryId), category, term: str(m.term), ...range,
    reason: str(m.reason), question: str(m.question),
  };
}

function cleanPreScan(preScan: unknown, length: number): CleanPreScan {
  const p = isRecord(preScan) ? preScan : {};
  const explicit = isRecord(p.explicit) ? p.explicit : {};
  const matches = arrayOf(p.matches)
    .map((m) => cleanMatch(m, length))
    .filter((m): m is PreScanMatch => m !== null);
  return { matches, dates: cleanSpans(explicit.dates, length), money: cleanSpans(explicit.money, length) };
}

// ---------------------------------------------------------------------------
// Pipeline steps
// ---------------------------------------------------------------------------

interface ItemStep {
  items: VerifiedItem[];
  itemsByInputIndex: Map<number, VerifiedItem>;
  rejected: RejectedItem[];
}

function processItems(
  rawItems: readonly unknown[], text: string, preScan: CleanPreScan, options: ResolvedOptions,
  verify: ReturnType<typeof createQuoteVerifier>,
): ItemStep {
  const pending: PendingItem[] = [];
  const rejected: RejectedItem[] = [];
  rawItems.forEach((raw, index) => {
    const outcome = verifyLlmItem(raw, index, verify);
    if (outcome.ok) pending.push(applyDowngrades(outcome.item, preScan, options, text));
    else rejected.push(outcome.rejection);
  });

  const items = finalizeItems(pending);
  const itemsByInputIndex = new Map<number, VerifiedItem>();
  pending.forEach((p, i) => {
    const item = items[i];
    if (item !== undefined) itemsByInputIndex.set(p.inputIndex, item);
  });
  return { items, itemsByInputIndex, rejected };
}

/** Person-confirmed points replace their items; the index map is updated to the new objects. */
function applyConfirmationsInPlace(step: ItemStep, confirmations: unknown): void {
  const updated = applyUserConfirmations(step.items, confirmations);
  const byId = new Map(updated.map((i) => [i.id, i]));
  for (const [index, item] of step.itemsByInputIndex) {
    const next = byId.get(item.id);
    if (next !== undefined) step.itemsByInputIndex.set(index, next);
  }
  step.items = updated;
}

function computeStats(items: readonly VerifiedItem[], rejected: readonly RejectedItem[], dropped: number): AuditStats {
  const count = (status: VerifiedItem["status"]): number => items.filter((i) => i.status === status).length;
  return {
    confirmed: count("confirmed"),
    unclear: count("unclear"),
    missing: count("missing"),
    rejected: rejected.length,
    downgraded: items.filter((i) => i.status !== i.originalStatus && i.confirmedByUser === undefined).length,
    droppedQuestions: dropped,
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Stage 3: verify the LLM extraction against the original text and assemble the audit.
 * Pure and deterministic: no I/O, no clock, no randomness. Never throws on bad LLM data.
 */
export function assemble(input: AssembleInput): AuditResult {
  const safeInput: unknown = input;
  const root = isRecord(safeInput) ? safeInput : {};
  const text = typeof root.originalText === "string" ? root.originalText : "";
  const extraction = isRecord(root.extraction) ? root.extraction : {};
  const options = resolveOptions(root.options);
  const preScan = cleanPreScan(root.preScan, text.length);
  const verify = createQuoteVerifier(text);

  const itemStep = processItems(arrayOf(extraction.items), text, preScan, options, verify);
  applyConfirmationsInPlace(itemStep, root.userConfirmations);
  const vague = mergeVagueTerms(preScan, arrayOf(extraction.vagueTerms), verify, text);
  const decisions = computeDecisionStates(itemStep.items);
  const rejected = [...itemStep.rejected, ...vague.rejected];

  const { questions, dropped } = buildQuestions({
    rawQuestions: arrayOf(extraction.questions),
    itemsByInputIndex: itemStep.itemsByInputIndex,
    decisions,
    vagueTerms: vague.vagueTerms,
    maxQuestions: options.maxQuestions,
    userConfirmedIds: new Set(itemStep.items.filter((i) => i.confirmedByUser !== undefined).map((i) => i.id)),
  });

  return {
    items: itemStep.items,
    rejected,
    vagueTerms: vague.vagueTerms,
    decisions,
    brief: buildBrief(itemStep.items, decisions),
    checklist: buildChecklist(itemStep.items, decisions),
    questions,
    readiness: computeReadiness(decisions, vague.vagueTerms, itemStep.items),
    stats: computeStats(itemStep.items, rejected, dropped),
  };
}
