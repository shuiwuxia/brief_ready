// What kind of input a question gets on the client's answer page, and how an answer
// is checked and written down. Shared by the server (validation) and the browser (form).
import { STANDARD_DECISIONS } from "../stage3/constants";

export type AnswerKind = "text" | "date" | "money" | "choice";

export interface QuestionSpec { kind: AnswerKind; options?: string[]; label: string; hint?: string }

export const CURRENCIES = [
  { code: "INR", symbol: "₹", name: "Indian rupees (₹)" },
  { code: "USD", symbol: "$", name: "US dollars ($)" },
  { code: "EUR", symbol: "€", name: "Euros (€)" },
  { code: "GBP", symbol: "£", name: "British pounds (£)" },
] as const;

export const PLATFORM_OPTIONS = ["Website", "iPhone app", "Android app", "Desktop app"];
export const MAX_ANSWER_CHARS = 2000;
export const MAX_QUESTION_CHARS = 400;
export const MAX_QUESTIONS = 12;

export function specFor(decisionId: string | null | undefined): QuestionSpec {
  const label = STANDARD_DECISIONS.find((d) => d.id === decisionId)?.label ?? "Other";
  switch (decisionId) {
    case "deadline": return { kind: "date", label, hint: "Pick the date you need it by." };
    case "budget": return { kind: "money", label, hint: "A rough figure or the top of your range is fine." };
    case "platform": return { kind: "choice", options: PLATFORM_OPTIONS, label, hint: "Tick everything that applies." };
    default: return { kind: "text", label };
  }
}

/** Remove control, zero-width and direction-override characters; collapse spaces. */
export function cleanText(s: unknown): string {
  if (typeof s !== "string") return "";
  return s
    .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁤⁦-⁩﻿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface RawAnswer {
  questionId: string;
  unsure?: boolean;
  text?: string;
  date?: string;
  amount?: string;
  currency?: string;
  choices?: string[];
  other?: string;
}

export type Rendered =
  | { ok: true; skipped: boolean; unsure: boolean; display: string }
  | { ok: false; error: string };

export const UNSURE_TEXT = "Not decided yet";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Check one answer and write it the way the audit can read it ("15 March 2026", "₹50,000"). */
export function renderAnswer(spec: Pick<QuestionSpec, "kind" | "options">, raw: RawAnswer, today: Date = new Date()): Rendered {
  if (raw.unsure === true) return { ok: true, skipped: false, unsure: true, display: UNSURE_TEXT };
  const skipped: Rendered = { ok: true, skipped: true, unsure: false, display: "" };
  switch (spec.kind) {
    case "text": {
      const t = cleanText(raw.text);
      if (!t) return skipped;
      if (t.length > MAX_ANSWER_CHARS) return { ok: false, error: `An answer is too long (the limit is ${MAX_ANSWER_CHARS.toLocaleString("en")} characters).` };
      return { ok: true, skipped: false, unsure: false, display: t };
    }
    case "date": {
      const v = typeof raw.date === "string" ? raw.date.trim() : "";
      if (!v) return skipped;
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
      if (!m) return { ok: false, error: "Please pick a valid date." };
      const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return { ok: false, error: "Please pick a valid date." };
      const t0 = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
      if (dt.getTime() < t0 - 86_400_000) return { ok: false, error: "Please pick a date from today onwards." };
      if (y > today.getUTCFullYear() + 10) return { ok: false, error: "That date is too far away. Please check it." };
      return { ok: true, skipped: false, unsure: false, display: `${d} ${MONTHS[mo - 1]} ${y}` };
    }
    case "money": {
      const a = typeof raw.amount === "string" ? raw.amount.replace(/[,\s]/g, "") : "";
      if (!a) return skipped;
      if (!/^\d{1,12}(\.\d{1,2})?$/.test(a) || Number(a) <= 0) return { ok: false, error: "Please enter the amount as a number, for example 50000." };
      const cur = CURRENCIES.find((c) => c.code === raw.currency);
      if (!cur) return { ok: false, error: "Please choose a currency." };
      const [whole, cents] = a.split(".");
      const grouped = Number(whole).toLocaleString("en-US");
      return { ok: true, skipped: false, unsure: false, display: `${cur.symbol}${grouped}${cents ? "." + cents : ""}` };
    }
    case "choice": {
      const options = spec.options ?? [];
      const picked = Array.isArray(raw.choices) ? raw.choices : [];
      if (picked.some((c) => typeof c !== "string" || !options.includes(c))) return { ok: false, error: "Please choose from the options shown." };
      const unique = options.filter((o) => picked.includes(o));
      const other = cleanText(raw.other);
      if (other.length > 100) return { ok: false, error: "The 'something else' answer is too long." };
      const parts = other ? [...unique, other] : unique;
      if (parts.length === 0) return skipped;
      return { ok: true, skipped: false, unsure: false, display: parts.join(", ") };
    }
  }
}
