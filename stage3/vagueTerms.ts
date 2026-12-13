import { LLM_VAGUE_CATEGORY, genericVagueQuestion } from "./constants";
import { isRecord } from "./items";
import type { QuoteVerifier } from "./verifyQuotes";
import type { CleanPreScan, RejectedItem, VagueTerm } from "./types";

interface Candidate {
  term: string; start: number; end: number; category: string; reason: string; question: string;
  fromScan: boolean; fromLlm: boolean; order: number;
}

function scanCandidates(preScan: CleanPreScan, originalText: string): Candidate[] {
  return preScan.matches.map((m, i) => ({
    term: originalText.slice(m.start, m.end), start: m.start, end: m.end,
    category: m.category, reason: m.reason, question: m.question,
    fromScan: true, fromLlm: false, order: i,
  }));
}

function llmCandidates(
  raw: readonly unknown[], verify: QuoteVerifier, offset: number,
): { candidates: Candidate[]; rejected: RejectedItem[] } {
  const candidates: Candidate[] = [];
  const rejected: RejectedItem[] = [];

  raw.forEach((entry, index) => {
    const quote: unknown = isRecord(entry) ? entry.quote : undefined;
    const reason = isRecord(entry) && typeof entry.reason === "string" ? entry.reason : "";
    const check = verify(quote);
    if (!check.ok) {
      rejected.push({
        index, kind: "vagueTerm", statement: typeof quote === "string" ? quote : "",
        claimedStatus: null, claimedQuote: typeof quote === "string" ? quote : null,
        code: check.code, message: check.message,
      });
      return;
    }
    candidates.push({
      term: check.passage, start: check.start, end: check.end,
      category: LLM_VAGUE_CATEGORY, reason, question: genericVagueQuestion(check.passage),
      fromScan: false, fromLlm: true, order: offset + index,
    });
  });
  return { candidates, rejected };
}

function overlaps(a: Candidate, b: Candidate): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Fold `other` into `kept`: the span of `kept` stays, scan metadata wins over LLM metadata. */
function absorb(kept: Candidate, other: Candidate): void {
  if (!kept.fromScan && other.fromScan) {
    kept.category = other.category;
    kept.reason = other.reason;
    kept.question = other.question;
  }
  kept.fromScan ||= other.fromScan;
  kept.fromLlm ||= other.fromLlm;
}

/** Longer spans first; ties broken by position, then scan before LLM, then input order. */
function byPreference(a: Candidate, b: Candidate): number {
  return (b.end - b.start) - (a.end - a.start)
    || a.start - b.start
    || Number(b.fromScan) - Number(a.fromScan)
    || a.order - b.order;
}

function toVagueTerm(c: Candidate): VagueTerm {
  const source = c.fromScan && c.fromLlm ? "both" : c.fromScan ? "scan" : "llm";
  return {
    term: c.term, start: c.start, end: c.end, category: c.category,
    reason: c.reason, question: c.question, source,
  };
}

export function mergeVagueTerms(
  preScan: CleanPreScan, rawLlmTerms: readonly unknown[], verify: QuoteVerifier, originalText: string,
): { vagueTerms: VagueTerm[]; rejected: RejectedItem[] } {
  const scan = scanCandidates(preScan, originalText);
  const llm = llmCandidates(rawLlmTerms, verify, scan.length);

  const kept: Candidate[] = [];
  for (const candidate of [...scan, ...llm.candidates].sort(byPreference)) {
    const host = kept.find((k) => overlaps(k, candidate));
    if (host === undefined) kept.push({ ...candidate });
    else absorb(host, candidate);
  }

  kept.sort((a, b) => a.start - b.start || a.end - b.end);
  return { vagueTerms: kept.map(toVagueTerm), rejected: llm.rejected };
}
