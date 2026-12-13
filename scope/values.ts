// Reading dates and amounts of money out of the client's own words, so that code (not the AI)
// can say whether a new message really changes a date or a budget.

export type Currency = "INR" | "USD" | "EUR" | "GBP";
export interface Money { amount: number; currency: Currency | null }
/** year is null when the client wrote only a day and a month ("5 May"). */
export interface DateValue { year: number | null; month: number; day: number }

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function monthNumber(word: string): number | null {
  const w = word.toLowerCase();
  const i = MONTH_NAMES.findIndex((m) => m === w || (w.length >= 3 && m.startsWith(w.slice(0, 3)) && (w.length === 3 || w === "sept" || m.startsWith(w))));
  return i === -1 ? null : i + 1;
}

function validDay(year: number | null, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const y = year ?? 2024; // a leap year, so "29 February" without a year is accepted
  return day <= new Date(Date.UTC(y, month, 0)).getUTCDate();
}

const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

/** Parse one date written the way clients write them. Returns null when it is not a calendar date. */
export function parseDate(text: string): DateValue | null {
  const t = text.trim();
  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(t);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/.exec(t);
  if (m) {
    let a = Number(m[1]); let b = Number(m[2]);
    let y = Number(m[3]);
    if (m[3]!.length === 2) y += 2000;
    if (b > 12 && a <= 12) [a, b] = [b, a]; // 03/15/2026 is clearly month-first
    return build(y, b, a); // otherwise day first, as is usual in India and the UK
  }
  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b(?:,?\\s+(\\d{4}))?`, "i").exec(t);
  if (m) { const mo = monthNumber(m[2]!); return mo ? build(m[3] ? Number(m[3]) : null, mo, Number(m[1])) : null; }
  m = new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "i").exec(t);
  if (m) { const mo = monthNumber(m[1]!); return mo ? build(m[3] ? Number(m[3]) : null, mo, Number(m[2])) : null; }
  return null;
}

function build(year: number | null, month: number, day: number): DateValue | null {
  if (year !== null && (year < 1990 || year > 2200)) return null;
  return validDay(year, month, day) ? { year, month, day } : null;
}

/** Two dates are the same day. A missing year matches any year. */
export function sameDate(a: DateValue, b: DateValue): boolean {
  if (a.month !== b.month || a.day !== b.day) return false;
  return a.year === null || b.year === null || a.year === b.year;
}

export function describeDate(d: DateValue): string {
  const name = MONTH_NAMES[d.month - 1] ?? "";
  return `${d.day} ${name.charAt(0).toUpperCase()}${name.slice(1)}${d.year === null ? "" : ` ${d.year}`}`;
}

const MULTIPLIER: Record<string, number> = { k: 1e3, m: 1e6, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7 };

function currencyOf(word: string): Currency | null {
  const w = word.toLowerCase().replace(/\./g, "");
  if (w === "₹" || w === "rs" || w === "inr" || w === "rupees") return "INR";
  if (w === "$" || w === "usd" || w === "dollars") return "USD";
  if (w === "€" || w === "eur" || w === "euros") return "EUR";
  if (w === "£" || w === "gbp" || w === "pounds") return "GBP";
  return null;
}

/** Parse one amount like "₹50,000", "Rs. 2 lakh", "$5k", "50,000 rupees". */
export function parseMoney(text: string): Money | null {
  const t = text.trim();
  let m = /([$€£₹]|\bRs\.?|\bINR|\bUSD|\bEUR|\bGBP)\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(k|m|lakhs?|lacs?|crores?)\b)?/i.exec(t);
  let cur: Currency | null; let digits: string; let mult: string | undefined;
  if (m) { cur = currencyOf(m[1]!); digits = m[2]!; mult = m[3]; }
  else {
    m = /\b(\d[\d,]*(?:\.\d+)?)\s?(k|m|lakhs?|lacs?|crores?)?\s?(dollars|rupees|usd|inr|euros|eur|pounds|gbp)?\b/i.exec(t);
    if (!m || (!m[2] && !m[3])) return null;
    digits = m[1]!; mult = m[2]; cur = m[3] ? currencyOf(m[3]) : null;
  }
  const base = Number(digits.replace(/,/g, ""));
  if (!Number.isFinite(base) || base <= 0) return null;
  const factor = mult ? MULTIPLIER[mult.toLowerCase()] ?? 1 : 1;
  if (!cur && mult && /^(lakhs?|lacs?|crores?)$/i.test(mult)) cur = "INR";
  return { amount: Math.round(base * factor * 100) / 100, currency: cur };
}

/** True when the two amounts are different money. Different currencies only count when the numbers match. */
export function moneyDiffers(a: Money, b: Money): boolean {
  if (Math.abs(a.amount - b.amount) > 0.005) return true;
  return a.currency !== null && b.currency !== null && a.currency !== b.currency;
}

export function describeMoney(m: Money): string {
  const sym = m.currency === "INR" ? "₹" : m.currency === "USD" ? "$" : m.currency === "EUR" ? "€" : m.currency === "GBP" ? "£" : "";
  return `${sym}${m.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

/** The sentence (or line) that contains [start, end). Used so a flag is judged in its own sentence. */
export function sentenceAround(text: string, start: number, end: number): { start: number; end: number } {
  const boundary = /[.!?](?=\s+["“(A-Z]|\s*$)|\n/g;
  let s = 0; let e = text.length;
  for (const m of text.matchAll(boundary)) {
    const at = m.index ?? 0;
    const after = at + m[0].length;
    if (after <= start) s = after;
    else if (at >= end) { e = m[0] === "\n" ? at : after; break; }
  }
  while (s < e && /\s/.test(text[s] ?? "")) s++;
  while (e > s && /\s/.test(text[e - 1] ?? "")) e--;
  return { start: s, end: e };
}
