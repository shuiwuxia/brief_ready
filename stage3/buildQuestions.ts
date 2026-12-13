import {
  LLM_ONLY_VAGUE_PRIORITY, PRIORITIES, PRIORITY_RANK, VAGUE_CATEGORIES, VAGUE_CATEGORY_DECISION,
  VAGUE_CATEGORY_PRIORITY, decisionIndex, findDecision, genericVagueQuestion,
} from "./constants";
import { asDecisionId, isRecord } from "./items";
import { normalizeForDedupe, oneLine } from "./normalize";
import type {
  ClientQuestion, DecisionId, DecisionState, Priority, VagueCategory, VagueTerm, VerifiedItem,
} from "./types";

/** Lower rank wins when two candidates compete for the same decision. */
const SOURCE_RANK = { llm: 0, vague: 1, fallback: 2 } as const;
type CandidateSource = keyof typeof SOURCE_RANK;

interface Candidate {
  text: string;
  priority: Priority;
  itemId: string | null;
  decisionId: DecisionId | null;
  source: CandidateSource;
  order: number;
}

export interface QuestionInput {
  rawQuestions: readonly unknown[];
  /** Surviving items keyed by their index in ExtractionResponse.items. */
  itemsByInputIndex: ReadonlyMap<number, VerifiedItem>;
  decisions: readonly DecisionState[];
  vagueTerms: readonly VagueTerm[];
  maxQuestions: number;
  /** Ids of items a person confirmed. */
  userConfirmedIds: ReadonlySet<string>;
}

function asPriority(value: unknown): Priority | null {
  return PRIORITIES.find((p) => p === value) ?? null;
}

function higherPriority(a: Priority, b: Priority): Priority {
  return PRIORITY_RANK[a] <= PRIORITY_RANK[b] ? a : b;
}

/** A question about a standard decision is never ranked below that decision's own priority. */
function raiseToDecisionPriority(priority: Priority, decisionId: DecisionId | null): Priority {
  const decision = findDecision(decisionId);
  return decision === undefined ? priority : higherPriority(priority, decision.priority);
}

// ---------------------------------------------------------------------------
// Candidate sources
// ---------------------------------------------------------------------------

function llmCandidate(raw: unknown, order: number, items: ReadonlyMap<number, VerifiedItem>): Candidate | null {
  if (!isRecord(raw)) return null;
  const text = typeof raw.text === "string" ? oneLine(raw.text) : "";
  const priority = asPriority(raw.priority);
  if (text === "" || priority === null) return null;

  let item: VerifiedItem | undefined;
  if (raw.itemIndex !== null && raw.itemIndex !== undefined) {
    if (typeof raw.itemIndex !== "number" || !Number.isInteger(raw.itemIndex)) return null;
    item = items.get(raw.itemIndex);
    if (item === undefined) return null; // out of range, or points at a rejected item
    if (item.confirmedByUser !== undefined) return null; // a person already answered it
  }
  const decisionId = asDecisionId(raw.decisionId) ?? item?.decisionId ?? null;
  if (item === undefined && decisionId === null) return null;

  return {
    text, priority: raiseToDecisionPriority(priority, decisionId),
    itemId: item?.id ?? null, decisionId, source: "llm", order,
  };
}

function fallbackCandidates(decisions: readonly DecisionState[], offset: number): Candidate[] {
  const out: Candidate[] = [];
  for (const state of decisions) {
    const decision = findDecision(state.id);
    if (state.state === "settled" || decision === undefined) continue;
    out.push({
      text: decision.fallbackQuestion, priority: decision.priority,
      itemId: state.itemIds[0] ?? null, decisionId: decision.id,
      source: "fallback", order: offset + out.length,
    });
  }
  return out;
}

function asVagueCategory(value: string): VagueCategory | null {
  return VAGUE_CATEGORIES.find((c) => c === value) ?? null;
}

/** One question per vague category, using the first term (by position) of that category. */
function vagueCandidates(terms: readonly VagueTerm[], offset: number): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const term of terms) {
    if (seen.has(term.category)) continue;
    seen.add(term.category);
    const category = asVagueCategory(term.category);
    const decisionId = category === null ? null : VAGUE_CATEGORY_DECISION[category] ?? null;
    const priority = category === null ? LLM_ONLY_VAGUE_PRIORITY : VAGUE_CATEGORY_PRIORITY[category];
    const text = oneLine(term.question) || genericVagueQuestion(term.term);
    out.push({ text, priority, itemId: null, decisionId, source: "vague", order: offset + out.length });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Selection, ordering, de-duplication and cap
// ---------------------------------------------------------------------------

function isStandardDecision(id: DecisionId | null): id is Exclude<DecisionId, "other"> {
  return findDecision(id) !== undefined;
}

function betterFor(a: Candidate, b: Candidate): Candidate {
  const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (byPriority !== 0) return byPriority < 0 ? a : b;
  const bySource = SOURCE_RANK[a.source] - SOURCE_RANK[b.source];
  if (bySource !== 0) return bySource < 0 ? a : b;
  return a.order <= b.order ? a : b;
}

/** At most one question per standard decision; questions without one all pass through. */
function onePerDecision(candidates: readonly Candidate[]): Candidate[] {
  const best = new Map<DecisionId, Candidate>();
  const free: Candidate[] = [];
  for (const c of candidates) {
    if (!isStandardDecision(c.decisionId)) { free.push(c); continue; }
    const current = best.get(c.decisionId);
    best.set(c.decisionId, current === undefined ? c : betterFor(current, c));
  }
  return [...best.values(), ...free];
}

function compareCandidates(a: Candidate, b: Candidate): number {
  return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    || decisionIndex(a.decisionId) - decisionIndex(b.decisionId)
    || a.order - b.order;
}

function dedupeByText(sorted: readonly Candidate[]): Candidate[] {
  const seen = new Set<string>();
  return sorted.filter((c) => {
    const key = normalizeForDedupe(c.text);
    if (key === "" || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Keep every blocker; fill the remaining room (if any) with the best non-blockers. */
function applyCap(sorted: readonly Candidate[], max: number): Candidate[] {
  const blockers = sorted.filter((c) => c.priority === "blocker");
  const room = Math.max(0, max - blockers.length);
  const others = sorted.filter((c) => c.priority !== "blocker").slice(0, room);
  const keep = new Set([...blockers, ...others]);
  return sorted.filter((c) => keep.has(c));
}

export function buildQuestions(input: QuestionInput): { questions: ClientQuestion[]; dropped: number } {
  const llm: Candidate[] = [];
  let dropped = 0;
  input.rawQuestions.forEach((raw, i) => {
    const c = llmCandidate(raw, i, input.itemsByInputIndex);
    if (c === null) dropped++;
    else llm.push(c);
  });

  const offset = input.rawQuestions.length;
  const vague = vagueCandidates(input.vagueTerms, offset);
  const fallback = fallbackCandidates(input.decisions, offset + vague.length);

  // Decisions a person confirmed need no more questions, whatever their source.
  const answered = new Set(input.decisions.filter((d) => d.state === "settled")
    .filter((d) => d.itemIds.some((id) => input.userConfirmedIds.has(id))).map((d) => d.id));
  const open = [...llm, ...vague, ...fallback].filter((c) => c.decisionId === null || !answered.has(c.decisionId));
  const chosen = onePerDecision(open).sort(compareCandidates);
  const capped = applyCap(dedupeByText(chosen), input.maxQuestions);

  const questions = capped.map((c, i) => ({
    id: `q${i + 1}`, text: c.text, priority: c.priority, itemId: c.itemId, decisionId: c.decisionId,
  }));
  return { questions, dropped };
}
