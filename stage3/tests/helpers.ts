import type {
  AssembleInput, ExtractionResponse, LlmItem, LlmQuestion, LlmVagueTerm, PreScanMatch, PreScanResult, Span,
} from "../types";

type VagueCat = PreScanMatch["category"];

/** Locate `needle` (case-insensitive) in `text`, throwing in the TEST if the fixture is wrong. */
export function locate(text: string, needle: string, from = 0): { start: number; end: number } {
  const start = text.toLowerCase().indexOf(needle.toLowerCase(), from);
  if (start === -1) throw new Error(`fixture error: "${needle}" not in text`);
  return { start, end: start + needle.length };
}

export function preScanFor(
  text: string,
  terms: readonly [string, VagueCat][] = [],
  dates: readonly string[] = [],
  money: readonly string[] = [],
): PreScanResult {
  const matches: PreScanMatch[] = terms.map(([term, category], i) => ({
    entryId: `e${i}`, category, term, ...locate(text, term),
    reason: `"${term}" is vague`, question: `What exactly do you mean by "${term}"?`,
  }));
  const span = (t: string): Span => ({ text: t, ...locate(text, t) });
  return {
    matches,
    explicit: { dates: dates.map(span), money: money.map(span) },
    summary: { total: matches.length, hasDate: dates.length > 0, hasMoney: money.length > 0 },
  };
}

export function item(partial: Partial<LlmItem> & Pick<LlmItem, "category" | "statement" | "status">): LlmItem {
  return { quote: null, reason: "", decisionId: null, ...partial };
}

export function extraction(
  items: LlmItem[] = [], vagueTerms: LlmVagueTerm[] = [], questions: LlmQuestion[] = [],
): ExtractionResponse {
  return { items, vagueTerms, questions };
}

export function input(
  originalText: string, ex: ExtractionResponse, preScan: PreScanResult = preScanFor(originalText),
  options?: AssembleInput["options"],
): AssembleInput {
  return options === undefined ? { originalText, extraction: ex, preScan } : { originalText, extraction: ex, preScan, options };
}

/** Bypass the static types to feed deliberately malformed data. */
export function untrusted<T>(value: unknown): T {
  return value as T;
}
