/**
 * Position-preserving text normaliser.
 *
 * Rules (applied identically to the client text and to every quote):
 *   - Unicode NFC
 *   - lower-case
 *   - curly / typographic quotes  -> straight quotes
 *   - en / em / other dashes      -> "-"
 *   - zero-width characters       -> removed
 *   - any run of whitespace (incl. NBSP, tabs, newlines) -> one space
 *
 * Punctuation is kept. There is no fuzzy matching.
 *
 * The text is processed one "cluster" at a time (a code point plus any combining marks that
 * follow it). Every character of the normalised output records the [start, end) range of the
 * original cluster it came from, so a match in the normalised text can always be mapped back to
 * exact positions in the ORIGINAL text — even when lower-casing changes length ("İ" -> "i̇"),
 * when a character is a surrogate pair, or when NFC merges "e" + U+0301 into "é".
 */

export interface NormalizedText {
  /** The normalised string. */
  text: string;
  /** starts[i] = index in the original text where the cluster that produced text[i] begins. */
  starts: number[];
  /** ends[i] = index in the original text where that cluster ends (exclusive). */
  ends: number[];
}

const ZERO_WIDTH = new Set<number>([0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x180e]);
const SINGLE_QUOTES = new Set<number>([0x2018, 0x2019, 0x201a, 0x201b, 0x2032, 0x2035]);
const DOUBLE_QUOTES = new Set<number>([0x201c, 0x201d, 0x201e, 0x201f, 0x2033, 0x2036, 0x00ab, 0x00bb]);
const DASHES = new Set<number>([0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2212, 0xfe58, 0xfe63, 0xff0d]);

const WHITESPACE_RE = /^\s$/u;
const COMBINING_MARK_RE = /^\p{M}$/u;

function isWhitespace(ch: string): boolean {
  return WHITESPACE_RE.test(ch);
}

function isCombiningMark(ch: string): boolean {
  return COMBINING_MARK_RE.test(ch);
}

function mapPunctuation(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  if (SINGLE_QUOTES.has(cp)) return "'";
  if (DOUBLE_QUOTES.has(cp)) return '"';
  if (DASHES.has(cp)) return "-";
  return ch;
}

/** Normalise one cluster (base + combining marks), returning its replacement code points. */
function normalizeCluster(cluster: string): string[] {
  const lowered = cluster.normalize("NFC").toLowerCase();
  const out: string[] = [];
  for (const ch of lowered) {
    const cp = ch.codePointAt(0) ?? 0;
    if (ZERO_WIDTH.has(cp)) continue;
    out.push(mapPunctuation(ch));
  }
  return out;
}

interface Cluster { value: string; start: number; end: number }

/** Split text into clusters of one base code point plus trailing combining marks. */
function* clusters(text: string): Generator<Cluster> {
  let i = 0;
  while (i < text.length) {
    const start = i;
    const first = String.fromCodePoint(text.codePointAt(i) ?? 0);
    i += first.length;
    let value = first;
    while (i < text.length) {
      const next = String.fromCodePoint(text.codePointAt(i) ?? 0);
      if (!isCombiningMark(next)) break;
      value += next;
      i += next.length;
    }
    yield { value, start, end: i };
  }
}

export function normalizeWithMap(original: string): NormalizedText {
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let lastWasSpace = false;

  for (const cluster of clusters(original)) {
    const cp = cluster.value.codePointAt(0) ?? 0;
    if (ZERO_WIDTH.has(cp) && cluster.value.length === String.fromCodePoint(cp).length) continue;

    if (isWhitespace(cluster.value)) {
      if (lastWasSpace) {
        ends[ends.length - 1] = cluster.end; // extend the collapsed space over this run
      } else {
        parts.push(" ");
        starts.push(cluster.start);
        ends.push(cluster.end);
        lastWasSpace = true;
      }
      continue;
    }

    for (const piece of normalizeCluster(cluster.value)) {
      // A piece may be 2 UTF-16 units (astral character); map every unit to the same cluster.
      for (let u = 0; u < piece.length; u++) {
        starts.push(cluster.start);
        ends.push(cluster.end);
      }
      parts.push(piece);
      lastWasSpace = false;
    }
  }

  return { text: parts.join(""), starts, ends };
}

/** Normalise a quote the same way as the text; surrounding whitespace is trimmed. */
export function normalizeQuote(quote: string): string {
  return normalizeWithMap(quote).text.trim();
}

/** Number of visible (non-space) code points in an already-normalised string. */
export function visibleLength(normalized: string): number {
  let n = 0;
  for (const ch of normalized) if (ch !== " ") n++;
  return n;
}

/** Normalisation used for de-duplicating questions: lower-case, punctuation removed. */
export function normalizeForDedupe(text: string): string {
  return normalizeWithMap(text).text.replace(/[\p{P}\p{S}]/gu, "").replace(/\s+/g, " ").trim();
}

/** Collapse whitespace so a value can sit on one Markdown line without injecting structure. */
export function oneLine(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}
