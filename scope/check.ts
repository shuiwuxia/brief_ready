// The scope-creep alarm. The AI may suggest flags; code keeps a flag only when its evidence holds up:
// the quote is really in the new message, dates and amounts are really different from what was agreed,
// and the agreed point it refers to really exists. A second, AI-free set of rules catches the plain cases
// (a different date, a different amount, "can you also add…") so the alarm still works when the AI is down.
import { preScan } from "../prescan";
import { createQuoteVerifier } from "../stage3/verifyQuotes";
import { normalizeQuote } from "../stage3/normalize";
import type { LlmClient } from "../extract";
import { askForFlags, type AiFlag } from "./ai";
import { maskPII, unmaskDeep } from "../pii";
import { LIMITS, type FlagKind, type ReplyDrafts, type ScopeCheckResult, type ScopeFlag, type ScopeLock } from "./types";
import { describeDate, describeMoney, moneyDiffers, parseDate, parseMoney, sameDate, sentenceAround } from "./values";

const SHIFT_WORDS = /\b(earlier|sooner|postpone\w*|delay\w*|push(?:ed)?(?:\s+it)?\s+back|bring(?:ing)?\s+(?:it\s+)?forward|brought\s+forward|extend\w*|move(?:d)?\s+(?:up\s+|the\s+)?(?:date|deadline|launch|release|delivery)|(?:a|one|two|three|\d+)\s+(?:days?|weeks?|months?)\s+(?:earlier|later|sooner))\b/i;
const DEADLINE_CONTEXT = /\b(deadline|launch\w*|deliver\w*|ready|due|live|go[- ]live|need(?:s|ed)?\s+(?:it|this)|finish\w*|complet\w*|handover|release\w*|by|move\w*|shift\w*|push\w*|postpone\w*|earlier|sooner|extend\w*)\b/i;
const BUDGET_CONTEXT = /\b(budget|pay|paying|spend|afford|total|increase|raise|reduce|cut|up to|maximum|max)\b/i;
const BUDGET_SHIFT = /\b(increas\w*|rais\w+|higher|reduc\w+|lower\w*|cut|discount\w*|cheaper|stretch\w*)\b/i;
const BUDGET_NOUN = /\b(budget|price|cost|fee|quote)\b/i;
const ADDITION = /\b(?:also\W+(?:\w+\W+){0,3}?(?:add|include|build|make|create|need|want|have|support|integrate|get)\b|in addition|additionally|one more thing|another thing|on top of (?:that|this)|as well\b|while you(?:'|’)re at it|(?:can|could|would) you (?:please )?(?:also )?(?:add|include|build|make|create|set up)\b|please add\b|we(?:'|’)d (?:also )?like (?:an?|the|some)\b|extra feature|new feature)/i;

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

interface Ctx { message: string; lock: ScopeLock; scan: ReturnType<typeof preScan> }

const restates = (lock: ScopeLock, text: string): boolean => {
  const t = normalizeQuote(text);
  return lock.points.some((p) => {
    const q = normalizeQuote(p.quote);
    return q.length >= 8 && (t.includes(q) || (t.length >= 8 && q.includes(t)));
  });
};

/** Explicit dates in [start,end) that differ from the agreed deadline. */
function differentDates(ctx: Ctx, s: number, e: number): { text: string }[] {
  const agreed = ctx.lock.deadline?.value;
  if (!agreed) return [];
  const out: { text: string }[] = [];
  for (const span of ctx.scan.explicit.dates) {
    if (span.start < s || span.end > e) continue;
    const v = parseDate(span.text);
    if (v && !sameDate(v, agreed)) out.push({ text: span.text });
  }
  return out;
}

function differentMoney(ctx: Ctx, s: number, e: number): { text: string }[] {
  const agreed = ctx.lock.budget?.value;
  if (!agreed) return [];
  const out: { text: string }[] = [];
  for (const span of ctx.scan.explicit.money) {
    if (span.start < s || span.end > e) continue;
    const v = parseMoney(span.text);
    if (v && moneyDiffers(v, agreed)) out.push({ text: span.text });
  }
  return out;
}

/** Evidence for a deadline change inside one sentence, or null. */
function deadlineEvidence(ctx: Ctx, s: number, e: number): { to: string | null } | null {
  if (!ctx.lock.deadline) return null;
  const dates = differentDates(ctx, s, e);
  if (dates[0]) return { to: describeAs(dates[0].text, "date") };
  if (SHIFT_WORDS.test(ctx.message.slice(s, e))) return { to: null };
  return null;
}

function budgetEvidence(ctx: Ctx, s: number, e: number): { to: string | null } | null {
  if (!ctx.lock.budget) return null;
  const sentence = ctx.message.slice(s, e);
  const money = differentMoney(ctx, s, e);
  if (money[0]) return { to: describeAs(money[0].text, "money") };
  if (BUDGET_NOUN.test(sentence) && BUDGET_SHIFT.test(sentence)) return { to: null };
  return null;
}

function describeAs(text: string, kind: "date" | "money"): string {
  if (kind === "date") { const d = parseDate(text); return d ? describeDate(d) : flat(text); }
  const m = parseMoney(text); return m ? describeMoney(m) : flat(text);
}

const agreedDeadline = (l: ScopeLock) => (l.deadline ? (l.deadline.value ? describeDate(l.deadline.value) : flat(l.deadline.text)) : null);
const agreedBudget = (l: ScopeLock) => (l.budget ? (l.budget.value ? describeMoney(l.budget.value) : flat(l.budget.text)) : null);

function summaryFor(kind: FlagKind, from: string | null, to: string | null): string {
  if (kind === "deadline-change") return to ? `Changes the date: agreed ${from}, now ${to}` : `Asks to move the date (agreed ${from})`;
  if (kind === "budget-change") return to ? `Changes the budget: agreed ${from}, now ${to}` : `Raises a change to the budget (agreed ${from})`;
  if (kind === "contradiction") return "Says something different from what was agreed";
  return "Asks for something that was not agreed";
}

// ---------------------------------------------------------------------------
// Rules that need no AI
// ---------------------------------------------------------------------------
function ruleFlags(ctx: Ctx, includeAdditions: boolean): Omit<ScopeFlag, "id">[] {
  const out: Omit<ScopeFlag, "id">[] = [];
  const seen = new Set<string>();
  const push = (kind: FlagKind, s: number, e: number, to: string | null) => {
    const key = `${kind}:${s}`;
    if (seen.has(key)) return;
    seen.add(key);
    const from = kind === "deadline-change" ? agreedDeadline(ctx.lock) : kind === "budget-change" ? agreedBudget(ctx.lock) : null;
    // The quote is always a verbatim slice of the message (cut at a word if it is long), never a rewrite.
    let quote = ctx.message.slice(s, e);
    if (quote.length > 240) { quote = quote.slice(0, 240); const sp = quote.lastIndexOf(" "); if (sp > 120) quote = quote.slice(0, sp); }
    out.push({ kind, quote, start: s, end: s + quote.length, summary: summaryFor(kind, from, to), refersTo: null, refersToText: null, from, to, source: "rule" });
  };

  const spanSentence = (a: number, b: number) => sentenceAround(ctx.message, a, b);

  for (const span of ctx.scan.explicit.dates) {
    const { start: s, end: e } = spanSentence(span.start, span.end);
    if (!DEADLINE_CONTEXT.test(ctx.message.slice(s, e))) continue;
    const ev = deadlineEvidence(ctx, s, e);
    if (ev && ev.to !== null) push("deadline-change", s, e, ev.to);
  }
  for (const span of ctx.scan.explicit.money) {
    const { start: s, end: e } = spanSentence(span.start, span.end);
    if (!BUDGET_CONTEXT.test(ctx.message.slice(s, e))) continue;
    const ev = budgetEvidence(ctx, s, e);
    if (ev && ev.to !== null) push("budget-change", s, e, ev.to);
  }

  // Sentence by sentence: wording that shifts the date or budget with no figure, and "can you also add…" requests.
  let pos = 0;
  while (pos < ctx.message.length) {
    const r = sentenceAround(ctx.message, pos, pos + 1);
    const s = r.start; const e = Math.max(r.end, pos + 1);
    pos = e + 1;
    const sentence = ctx.message.slice(s, e);
    if (sentence.trim().length < 6) continue;
    const dl = deadlineEvidence(ctx, s, e);
    if (dl && dl.to === null) push("deadline-change", s, e, null);
    const bd = budgetEvidence(ctx, s, e);
    if (bd && bd.to === null) push("budget-change", s, e, null);
    const flagged = out.some((f) => f.start <= s && f.end >= Math.min(e, s + 1) && f.kind !== "addition");
    if (includeAdditions && !flagged && ADDITION.test(sentence) && !restates(ctx.lock, sentence)) push("addition", s, e, null);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Checking what the AI suggested
// ---------------------------------------------------------------------------
export interface Dropped { summary: string; reason: string }

export function verifyAiFlags(ctx: Ctx, suggestions: readonly AiFlag[]): { flags: Omit<ScopeFlag, "id">[]; dropped: Dropped[] } {
  const verify = createQuoteVerifier(ctx.message);
  const flags: Omit<ScopeFlag, "id">[] = [];
  const dropped: Dropped[] = [];
  for (const s of suggestions) {
    const drop = (reason: string) => dropped.push({ summary: s.summary, reason });
    const found = verify(s.quote);
    if (!found.ok) { drop(found.message); continue; }
    const point = s.refersTo === null ? null : ctx.lock.points.find((p) => p.id === s.refersTo) ?? null;
    if (s.refersTo !== null && point === null) { drop(`It points at "${s.refersTo}", which is not an agreed point.`); continue; }
    const sent = sentenceAround(ctx.message, found.start, found.end);
    let from: string | null = null; let to: string | null = null;

    if (s.kind === "deadline-change") {
      const ev = deadlineEvidence(ctx, sent.start, sent.end);
      if (!ev) { drop(ctx.lock.deadline ? "No date in the message differs from the agreed one." : "No deadline was agreed, so nothing can have changed."); continue; }
      from = agreedDeadline(ctx.lock); to = ev.to;
    } else if (s.kind === "budget-change") {
      const ev = budgetEvidence(ctx, sent.start, sent.end);
      if (!ev) { drop(ctx.lock.budget ? "No amount in the message differs from the agreed budget." : "No budget was agreed, so nothing can have changed."); continue; }
      from = agreedBudget(ctx.lock); to = ev.to;
    } else if (s.kind === "contradiction") {
      if (!point) { drop("A contradiction must name the agreed point it contradicts."); continue; }
      if (normalizeQuote(found.passage) === normalizeQuote(point.quote)) { drop("The message only repeats the agreed point."); continue; }
    } else if (restates(ctx.lock, found.passage)) {
      drop("The message only repeats something already agreed."); continue;
    }
    flags.push({
      kind: s.kind, quote: found.passage, start: found.start, end: found.end, summary: s.summary,
      refersTo: point?.id ?? null, refersToText: point?.statement ?? null, from, to, source: "ai",
    });
  }
  return { flags, dropped };
}

function dedupe(list: Omit<ScopeFlag, "id">[]): ScopeFlag[] {
  const kept: Omit<ScopeFlag, "id">[] = [];
  for (const f of list) {
    if (kept.some((k) => k.kind === f.kind && k.start < f.end && f.start < k.end)) continue;
    kept.push(f);
  }
  return kept.sort((a, b) => a.start - b.start).slice(0, LIMITS.flags).map((f, i) => ({ ...f, id: `f${i + 1}` }));
}

// ---------------------------------------------------------------------------
// Ready-made replies
// ---------------------------------------------------------------------------
export function draftReplies(flags: readonly ScopeFlag[]): ReplyDrafts | null {
  if (flags.length === 0) return null;
  const q = (f: ScopeFlag) => `"${clip(flat(f.quote), 140)}"`;
  const inc: string[] = []; const ext: string[] = [];
  for (const f of flags) {
    if (f.kind === "deadline-change") {
      inc.push(f.to ? `- Date: I'll work to ${f.to} instead of ${f.from}.` : `- Date: I'll adjust the schedule as you asked (it was ${f.from}).`);
      ext.push(`- Date: ${f.to ? `moving from ${f.from} to ${f.to}` : `moving the agreed date (${f.from})`} changes the plan. I'll confirm what is possible, and any effect on cost, before I change it.`);
    } else if (f.kind === "budget-change") {
      inc.push(f.to ? `- Budget: noted, ${f.to} instead of ${f.from}.` : `- Budget: noted your change to what we agreed (${f.from}).`);
      ext.push(`- Budget: we agreed ${f.from}${f.to ? `, and now it is ${f.to}` : ""}. A change means we should either re-scope or re-quote, so I'll send you the options.`);
    } else if (f.kind === "contradiction") {
      inc.push(`- ${q(f)}: understood, I'll go with this instead of "${f.refersToText ?? "what we agreed"}".`);
      ext.push(`- ${q(f)}: this differs from what we agreed ("${f.refersToText ?? "the agreed scope"}"). Changing it means rework, so I'll confirm the time and cost first.`);
    } else {
      inc.push(`- ${q(f)}: I'll include this in the current scope.`);
      ext.push(`- ${q(f)}: this is new work beyond what we agreed. I'll send a short estimate of the extra time and cost.`);
    }
  }
  return {
    included: `Hi,\n\nThanks for your message. Here is how I'm reading it:\n\n${inc.join("\n")}\n\nLet me know if I've misread anything and I'll carry on.`,
    extra: `Hi,\n\nThanks for your message. Before I go ahead, I want to check it against what we agreed:\n\n${ext.join("\n")}\n\nLet me know if you'd like to go ahead on that basis and I'll confirm the details in writing.`,
  };
}

// ---------------------------------------------------------------------------
// The whole check
// ---------------------------------------------------------------------------
export function checkWithoutAi(lock: ScopeLock, message: string): ScopeFlag[] {
  const ctx: Ctx = { message, lock, scan: preScan(message) };
  return dedupe(ruleFlags(ctx, true));
}

/** The lock as the AI sees it: emails and phone numbers hidden, like everywhere else in the app. */
function hiddenLock(lock: ScopeLock): ScopeLock {
  const h = (t: string) => maskPII(t).text;
  return {
    ...lock,
    points: lock.points.map((p) => ({ ...p, statement: h(p.statement), quote: h(p.quote) })),
    budget: lock.budget ? { ...lock.budget, text: h(lock.budget.text) } : null,
    deadline: lock.deadline ? { ...lock.deadline, text: h(lock.deadline.text) } : null,
  };
}

/** Never throws. If the AI fails, the code-only rules still run and the result says so. */
export async function checkScope(
  lock: ScopeLock, message: string, client: LlmClient, describeFailure: (errors: string[]) => string,
  options: { maskPII?: boolean; signal?: AbortSignal } = {},
): Promise<ScopeCheckResult> {
  const ctx: Ctx = { message, lock, scan: preScan(message) };
  const masked = options.maskPII === false ? null : maskPII(message);
  const ai = await askForFlags(masked ? hiddenLock(lock) : lock, masked ? masked.text : message, client, options.signal)
    .catch((e: unknown) => ({ ok: false as const, errors: [`Unexpected error: ${e instanceof Error ? e.message : String(e)}`] }));
  if (!ai.ok) {
    const flags = dedupe(ruleFlags(ctx, true));
    return { mode: "degraded", notice: describeFailure(ai.errors), flags, dropped: 0, replies: draftReplies(flags) };
  }
  // The AI saw "[email 1]"; put the real text back so its quotes can be checked against the original message.
  const suggestions = masked ? unmaskDeep(ai.flags, masked.tokens) : ai.flags;
  const verified = verifyAiFlags(ctx, suggestions);
  // With the AI working, code still adds date and amount changes the AI missed, but not "also add" guesses.
  const rules = ruleFlags(ctx, false).filter((f) => f.kind === "deadline-change" || f.kind === "budget-change");
  const flags = dedupe([...verified.flags, ...rules]);
  return { mode: "ok", notice: null, flags, dropped: verified.dropped.length, replies: draftReplies(flags) };
}
