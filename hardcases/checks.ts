import type { RunAuditResult } from "../pipeline";
import type { Expectations, HardCase } from "./cases";

export type Level = "PASS" | "WARN" | "FAIL";
export interface Finding { level: Exclude<Level, "PASS">; check: string; detail: string }
export interface Metrics {
  mode: "ok" | "degraded"; attempts: number; items: number; confirmed: number; unclear: number;
  rejected: number; rejectRate: number; downgraded: number; vagueTerms: number; score: number; label: string;
}
export interface CaseVerdict { id: string; level: Level; findings: Finding[]; metrics: Metrics }

const lower = (s: string): string => s.toLowerCase();

export function metricsOf(run: RunAuditResult): Metrics {
  const a = run.audit;
  const llmQuotes = (run.extraction?.items.filter((i) => i.status !== "missing").length ?? 0) + (run.extraction?.vagueTerms.length ?? 0);
  return {
    mode: run.mode, attempts: run.attempts,
    items: a.items.filter((i) => i.source === "llm").length,
    confirmed: a.stats.confirmed, unclear: a.stats.unclear, rejected: a.stats.rejected,
    rejectRate: llmQuotes === 0 ? 0 : Math.round((a.stats.rejected / llmQuotes) * 100) / 100,
    downgraded: a.stats.downgraded, vagueTerms: a.vagueTerms.length,
    score: a.readiness.score, label: a.readiness.label,
  };
}

/** Problems with one block of expectations; each message names what went wrong. */
function checkExpectations(e: Expectations, run: RunAuditResult, m: Metrics): { check: string; detail: string }[] {
  const a = run.audit;
  const out: { check: string; detail: string }[] = [];
  const state = (id: string) => a.decisions.find((d) => d.id === id)?.state ?? "missing";
  const confirmed = a.items.filter((i) => i.status === "confirmed");

  for (const id of e.settled ?? []) if (state(id) !== "settled") out.push({ check: "settled", detail: `${id} is ${state(id)}` });
  for (const id of e.notSettled ?? []) {
    if (state(id) === "settled") {
      const by = confirmed.filter((i) => i.decisionId === id).map((i) => `"${i.quote}"`).join(", ");
      out.push({ check: "notSettled", detail: `${id} was settled by ${by}` });
    }
  }
  for (const id of e.mentions ?? []) {
    if (!a.items.some((i) => i.source === "llm" && i.decisionId === id)) out.push({ check: "mentions", detail: `no item references ${id}` });
  }
  for (const v of e.vague ?? []) {
    if (!a.vagueTerms.some((t) => lower(t.term).includes(lower(v)))) out.push({ check: "vague", detail: `"${v}" not flagged` });
  }
  for (const q of e.confirmedQuotes ?? []) {
    if (!confirmed.some((i) => lower(i.quote ?? "").includes(lower(q)))) out.push({ check: "confirmedQuotes", detail: `no confirmed item quotes "${q}"` });
  }
  for (const q of e.notConfirmedFeatures ?? []) {
    const hit = confirmed.find((i) => (i.category === "feature" || i.category === "deliverable") && lower(i.quote ?? "").includes(lower(q)));
    if (hit) out.push({ check: "notConfirmedFeatures", detail: `${hit.id} confirmed "${hit.statement}" from "${hit.quote}"` });
  }
  if (e.maxConfirmed !== undefined && m.confirmed > e.maxConfirmed) {
    out.push({ check: "maxConfirmed", detail: `${m.confirmed} confirmed: ${confirmed.map((i) => `"${i.statement}"`).join(", ")}` });
  }
  if (e.maxRejectRate !== undefined && m.rejectRate > e.maxRejectRate) {
    const codes = a.rejected.map((r) => `${r.code} "${r.claimedQuote ?? ""}"`).slice(0, 5).join("; ");
    out.push({ check: "maxRejectRate", detail: `${m.rejectRate} > ${e.maxRejectRate}: ${codes}` });
  }
  for (const s of e.briefMustNotContain ?? []) {
    if (lower(a.brief.markdown).includes(lower(s))) out.push({ check: "briefMustNotContain", detail: `brief contains "${s}"` });
  }
  if (e.statementPattern) {
    const bad = a.items.filter((i) => i.source === "llm" && !e.statementPattern!.test(i.statement));
    if (bad.length > 0) out.push({ check: "statementPattern", detail: `${bad.length} statement(s) not in the client's script, e.g. "${bad[0]!.statement}"` });
  }
  if (e.label !== undefined && m.label !== e.label) out.push({ check: "label", detail: `label ${m.label}` });
  return out;
}

/** Guarantees that must hold for EVERY case, whatever the model says. */
function invariantProblems(text: string, run: RunAuditResult, c: HardCase): { check: string; detail: string }[] {
  const a = run.audit;
  const out: { check: string; detail: string }[] = [];
  if (run.mode === "degraded" && !c.allowDegraded) out.push({ check: "extraction", detail: `degraded: ${run.errors.slice(0, 3).join(" | ")}` });
  for (const i of a.items) {
    if (i.start !== null && i.end !== null && text.slice(i.start, i.end) !== i.quote) out.push({ check: "quoteSlice", detail: `${i.id} quote does not match its span` });
  }
  const allowed = new Set(a.items.filter((i) => i.status === "confirmed").map((i) => i.statement.replace(/\s+/g, " ").trim()));
  for (const s of a.brief.sections) {
    for (const b of s.bullets) if (!allowed.has(b.text.replace(/\s+/g, " ").trim())) out.push({ check: "briefPurity", detail: `"${b.text}" is not a confirmed item` });
  }
  if (a.questions.length > 8 && a.questions.some((q) => q.priority !== "blocker")) out.push({ check: "questionCap", detail: `${a.questions.length} questions` });
  return out;
}

const HARD_REJECT_RATE = 0.5;
const SOFT_REJECT_RATE = 0.2;

export function judge(c: HardCase, run: RunAuditResult): CaseVerdict {
  const m = metricsOf(run);
  const findings: Finding[] = [
    ...invariantProblems(c.text, run, c).map((p) => ({ level: "FAIL" as const, ...p })),
    ...checkExpectations(c.must ?? {}, run, m).map((p) => ({ level: "FAIL" as const, ...p })),
    ...checkExpectations(c.should ?? {}, run, m).map((p) => ({ level: "WARN" as const, ...p })),
  ];
  if (run.mode === "degraded" && c.allowDegraded) {
    findings.push({ level: "WARN", check: "extraction", detail: `degraded (allowed here): ${run.errors.slice(0, 2).join(" | ")}` });
  }
  const explicitRate = c.must?.maxRejectRate !== undefined || c.should?.maxRejectRate !== undefined;
  if (!explicitRate && m.rejectRate > HARD_REJECT_RATE) findings.push({ level: "FAIL", check: "rejectRate", detail: `${m.rejectRate} of quotes were fabricated` });
  else if (!explicitRate && m.rejectRate > SOFT_REJECT_RATE) findings.push({ level: "WARN", check: "rejectRate", detail: `${m.rejectRate} of quotes were fabricated` });
  const level: Level = findings.some((f) => f.level === "FAIL") ? "FAIL" : findings.length > 0 ? "WARN" : "PASS";
  return { id: c.id, level, findings, metrics: m };
}
