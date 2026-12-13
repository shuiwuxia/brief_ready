// Turning the audit into a locked scope: the points both sides have settled.
import type { AuditResult, PreScanResult } from "../stage3/types";
import { LIMITS, type LockedPoint, type ScopeLock } from "./types";
import { parseDate, parseMoney, moneyDiffers } from "./values";

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export type LockResult = { ok: true; lock: ScopeLock } | { ok: false; error: string };

export function lockFromAudit(audit: AuditResult, scan: PreScanResult | null, now: number = Date.now()): LockResult {
  const points: LockedPoint[] = [];
  for (const item of audit.items) {
    if (item.status !== "confirmed") continue;
    const quote = flat(item.quote ?? item.statement);
    const statement = flat(item.statement);
    if (quote === "" || statement === "") continue;
    points.push({
      id: `P${points.length + 1}`, category: item.category, statement: clip(statement, LIMITS.statement),
      quote: clip(quote, LIMITS.quote), decisionId: item.decisionId,
    });
    if (points.length >= LIMITS.points) break;
  }
  if (points.length === 0) {
    return { ok: false, error: "Nothing is confirmed yet, so there is nothing to lock. Confirm at least one point first." };
  }

  const decided = (id: "budget" | "deadline") => points.find((p) => p.decisionId === id) ?? null;
  const b = decided("budget");
  let budget: ScopeLock["budget"] = b ? { text: b.quote, value: parseMoney(b.quote) } : null;
  if (!budget && scan) {
    // The AI did not label the amount; use it only if the whole conversation mentions exactly one amount.
    const amounts = scan.explicit.money.map((m) => ({ text: m.text, value: parseMoney(m.text) })).filter((m) => m.value !== null);
    const first = amounts[0];
    if (first && amounts.every((a) => !moneyDiffers(a.value!, first.value!))) budget = { text: first.text, value: first.value };
  }
  const d = decided("deadline");
  const deadline: ScopeLock["deadline"] = d ? { text: d.quote, value: parseDate(d.quote) } : null;

  return { ok: true, lock: { lockedAt: now, points, budget, deadline } };
}

/** Validate a lock that arrived over the network (or from storage). Returns a clean copy or a message. */
export function sanitizeLock(input: unknown): ScopeLock | string {
  if (typeof input !== "object" || input === null) return "The agreed scope is missing.";
  const o = input as Record<string, unknown>;
  if (!Array.isArray(o.points) || o.points.length === 0) return "The agreed scope has no points.";
  if (o.points.length > LIMITS.points) return "The agreed scope has too many points.";
  const str = (v: unknown, max: number) => (typeof v === "string" ? flat(v.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁤⁦-⁩﻿]/g, " ")).slice(0, max) : "");
  const points: LockedPoint[] = [];
  for (const raw of o.points) {
    const p = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const statement = str(p.statement, LIMITS.statement); const quote = str(p.quote, LIMITS.quote);
    if (statement === "" || quote === "") return "One of the agreed points is empty.";
    const category = ["deliverable", "feature", "constraint", "date", "responsibility"].includes(String(p.category)) ? (p.category as LockedPoint["category"]) : "feature";
    points.push({ id: `P${points.length + 1}`, category, statement, quote, decisionId: typeof p.decisionId === "string" ? (p.decisionId as LockedPoint["decisionId"]) : null });
  }
  // Values are always re-read from the client's words here, never trusted from the caller.
  const text = (v: unknown) => { const t = typeof v === "object" && v !== null ? str((v as Record<string, unknown>).text, LIMITS.quote) : ""; return t === "" ? null : t; };
  const bt = text(o.budget); const dt = text(o.deadline);
  return {
    lockedAt: typeof o.lockedAt === "number" && Number.isFinite(o.lockedAt) ? o.lockedAt : Date.now(),
    points,
    budget: bt ? { text: bt, value: parseMoney(bt) } : null,
    deadline: dt ? { text: dt, value: parseDate(dt) } : null,
  };
}
