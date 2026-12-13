import { MIN_QUOTE_VISIBLE_CHARS } from "./constants";
import { normalizeQuote, normalizeWithMap, visibleLength, type NormalizedText } from "./normalize";
import type { RejectCode } from "./types";

export type QuoteCheck =
  | {
      ok: true;
      /** Start index in the ORIGINAL text. */
      start: number;
      /** End index in the ORIGINAL text (exclusive). */
      end: number;
      /** Number of whole-word occurrences in the text. */
      occurrences: number;
      /** originalText.slice(start, end): the client's exact words. */
      passage: string;
    }
  | { ok: false; code: RejectCode; message: string };

export type QuoteVerifier = (quote: unknown) => QuoteCheck;

const WORD_CHAR_RE = /^[\p{L}\p{N}\p{M}]$/u;

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && WORD_CHAR_RE.test(ch);
}

function codePointAtIndex(s: string, i: number): string | undefined {
  if (i < 0 || i >= s.length) return undefined;
  const cp = s.codePointAt(i);
  return cp === undefined ? undefined : String.fromCodePoint(cp);
}

function codePointBefore(s: string, i: number): string | undefined {
  if (i <= 0 || i > s.length) return undefined;
  const low = s.charCodeAt(i - 1);
  const isLowSurrogate = low >= 0xdc00 && low <= 0xdfff;
  const from = isLowSurrogate && i >= 2 ? i - 2 : i - 1;
  return codePointAtIndex(s, from);
}

function lastCodePoint(s: string): string | undefined {
  return codePointBefore(s, s.length);
}

/** True if the match at [idx, idx+len) in the normalised text does not cut through a word. */
function respectsWordBoundaries(norm: string, needle: string, idx: number): boolean {
  const first = codePointAtIndex(needle, 0);
  const last = lastCodePoint(needle);
  if (isWordChar(first) && isWordChar(codePointBefore(norm, idx))) return false;
  if (isWordChar(last) && isWordChar(codePointAtIndex(norm, idx + needle.length))) return false;
  return true;
}

function findAll(haystack: string, needle: string): number[] {
  const hits: number[] = [];
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) break;
    hits.push(idx);
    from = idx + 1;
  }
  return hits;
}

function shorten(text: string, max = 80): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function fail(code: RejectCode, message: string): QuoteCheck {
  return { ok: false, code, message };
}

/** Map a match in the normalised text back to [start, end) in the original text. */
function toOriginalRange(map: NormalizedText, idx: number, length: number): { start: number; end: number } {
  const start = map.starts[idx] ?? 0;
  const end = map.ends[idx + length - 1] ?? start;
  return { start, end };
}

/**
 * Build a verifier bound to one original text. The text is normalised once and reused for every
 * quote, which keeps 200+ items cheap.
 */
export function createQuoteVerifier(originalText: string): QuoteVerifier {
  const map = normalizeWithMap(originalText);

  return (quote: unknown): QuoteCheck => {
    if (typeof quote !== "string" || quote.trim() === "") {
      return fail("QUOTE_MISSING", "No quote was given, so there is nothing in the client's message to back this up.");
    }
    const needle = normalizeQuote(quote);
    const shown = shorten(quote);

    if (visibleLength(needle) < MIN_QUOTE_VISIBLE_CHARS) {
      return fail("QUOTE_TOO_SHORT", `The quote "${shown}" is too short to prove anything (minimum ${MIN_QUOTE_VISIBLE_CHARS} visible characters).`);
    }

    const hits = findAll(map.text, needle);
    if (hits.length === 0) {
      return fail("QUOTE_NOT_FOUND", `The quote "${shown}" does not appear in the client's message, so this claim was discarded.`);
    }

    const wholeWordHits = hits.filter((idx) => respectsWordBoundaries(map.text, needle, idx));
    const firstHit = wholeWordHits[0];
    if (firstHit === undefined) {
      return fail("QUOTE_PARTIAL_WORD", `The quote "${shown}" only appears inside a longer word, so it does not prove anything.`);
    }

    const { start, end } = toOriginalRange(map, firstHit, needle.length);
    return { ok: true, start, end, occurrences: wholeWordHits.length, passage: originalText.slice(start, end) };
  };
}

/** Convenience wrapper for one-off checks. */
export function verifyQuote(originalText: string, quote: unknown): QuoteCheck {
  return createQuoteVerifier(originalText)(quote);
}
