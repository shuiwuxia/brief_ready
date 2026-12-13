import { LEXICON, type LexiconEntry, type VagueCategory } from "./lexicon";

export const MAX_INPUT_CHARS = 20000;

export interface PreScanMatch {
  entryId: string;
  category: VagueCategory;
  term: string;      // exact text from the original message
  start: number;     // index in the ORIGINAL text (inclusive)
  end: number;       // index in the ORIGINAL text (exclusive)
  reason: string;
  question: string;
}

export interface Span { text: string; start: number; end: number }

export interface PreScanResult {
  matches: PreScanMatch[];
  explicit: { dates: Span[]; money: Span[] };
  summary: { total: number; byCategory: Partial<Record<VagueCategory, number>>; hasDate: boolean; hasMoney: boolean };
}

export interface Segment { text: string; match?: PreScanMatch }

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function wordToSource(word: string): string {
  return escapeRegExp(word.trim())
    .replace(/\s+/g, "\\s+")
    .replace(/-/g, "[-\\s]?")
    .replace(/'/g, "['\u2019]");
}

function compile(entry: LexiconEntry): RegExp | null {
  const parts: string[] = [];
  if (entry.words?.length) {
    const alt = [...entry.words].sort((a, b) => b.length - a.length).map(wordToSource).join("|");
    parts.push(`\\b(?:${alt})\\b`);
  }
  if (entry.pattern) parts.push(`(?:${entry.pattern})`);
  if (!parts.length) return null;
  const flags = (entry.flags ?? "i").replace(/g/g, "") + "g";
  return new RegExp(parts.join("|"), flags);
}

const COMPILED = LEXICON.map((entry) => ({ entry, re: compile(entry) })).filter(
  (x): x is { entry: LexiconEntry; re: RegExp } => x.re !== null,
);

const MONTHS = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAYS = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)";
const DATE_PATTERNS: RegExp[] = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/g,
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTHS}\\b(?:,?\\s+\\d{4})?`, "gi"),
  new RegExp(`\\b${MONTHS}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s+\\d{4})?`, "gi"),
  new RegExp(`\\b(?:by|before|on|until|till)\\s+(?:next\\s+)?${DAYS}\\b`, "gi"),
  /\b(?:in|within)\s+\d+\s+(?:day|week|month)s?\b/gi,
  /\bQ[1-4]\b/g,
];
const MONEY_PATTERNS: RegExp[] = [
  /(?:[$€£₹]|\bRs\.?|\bINR|\bUSD|\bEUR)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|lakhs?|lacs?|crores?)\b)?/gi,
  /\b\d[\d,]*(?:\.\d+)?\s?(?:dollars|rupees|usd|inr|euros|lakhs?|lacs?|crores?)\b/gi,
];

function collectSpans(text: string, patterns: RegExp[]): Span[] {
  const found: Span[] = [];
  for (const p of patterns) {
    const re = new RegExp(p.source, p.flags);
    for (const m of text.matchAll(re)) {
      if (m[0].length === 0) continue;
      found.push({ text: m[0], start: m.index!, end: m.index! + m[0].length });
    }
  }
  return resolveOverlaps(found);
}

// Keep the longest span when spans overlap; ties keep the earlier one.
function resolveOverlaps<T extends { start: number; end: number }>(items: T[]): T[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const kept: T[] = [];
  for (const item of sorted) {
    const last = kept[kept.length - 1];
    if (!last || item.start >= last.end) kept.push(item);
    else if (item.end - item.start > last.end - last.start) kept[kept.length - 1] = item;
  }
  return kept;
}

export function preScan(text: string): PreScanResult {
  if (typeof text !== "string") throw new TypeError("preScan expects a string");
  if (text.length > MAX_INPUT_CHARS) throw new RangeError(`Input is longer than ${MAX_INPUT_CHARS} characters`);

  const raw: PreScanMatch[] = [];
  for (const { entry, re } of COMPILED) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      if (m[0].length === 0) continue;
      raw.push({
        entryId: entry.id, category: entry.category, term: m[0],
        start: m.index!, end: m.index! + m[0].length,
        reason: entry.reason, question: entry.question,
      });
    }
  }
  const matches = resolveOverlaps(raw);
  const byCategory: Partial<Record<VagueCategory, number>> = {};
  for (const m of matches) byCategory[m.category] = (byCategory[m.category] ?? 0) + 1;

  const dates = collectSpans(text, DATE_PATTERNS);
  const money = collectSpans(text, MONEY_PATTERNS);
  return {
    matches,
    explicit: { dates, money },
    summary: { total: matches.length, byCategory, hasDate: dates.length > 0, hasMoney: money.length > 0 },
  };
}

// Splits the original text into plain and highlighted pieces for the UI.
export function toSegments(text: string, matches: PreScanMatch[]): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  for (const m of [...matches].sort((a, b) => a.start - b.start)) {
    if (m.start > pos) out.push({ text: text.slice(pos, m.start) });
    out.push({ text: text.slice(m.start, m.end), match: m });
    pos = m.end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos) });
  return out;
}
