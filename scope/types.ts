import type { Category, DecisionId } from "../stage3/types";
import type { DateValue, Money } from "./values";

export const FLAG_KINDS = ["addition", "deadline-change", "budget-change", "contradiction"] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

/** One point the owner agreed with the client, with the client's own words as evidence. */
export interface LockedPoint { id: string; category: Category; statement: string; quote: string; decisionId: DecisionId | null }

/** A snapshot of what was agreed. Later messages are compared with this, never with a moving target. */
export interface ScopeLock {
  lockedAt: number;
  points: LockedPoint[];
  /** The client's words for the budget / deadline, and the value code could read from them (null if it could not). */
  budget: { text: string; value: Money | null } | null;
  deadline: { text: string; value: DateValue | null } | null;
}

export interface ScopeFlag {
  id: string;
  kind: FlagKind;
  /** Exact words from the new message. Code has checked they are really there. */
  quote: string;
  start: number;
  end: number;
  summary: string;
  /** The agreed point this touches, when there is one. */
  refersTo: string | null;
  refersToText: string | null;
  /** For date and money changes: what was agreed, and what the message now says (null if it gives no figure). */
  from: string | null;
  to: string | null;
  /** "ai": proposed by the AI and then verified by code. "rule": found by code alone. */
  source: "ai" | "rule";
}

export interface ReplyDrafts { included: string; extra: string }

export interface ScopeCheckResult {
  /** "degraded": the AI was not available, so only code-based checks ran. */
  mode: "ok" | "degraded";
  notice: string | null;
  flags: ScopeFlag[];
  /** How many AI suggestions code threw away because the evidence did not hold up. */
  dropped: number;
  replies: ReplyDrafts | null;
}

/** One checked message, as stored in the session. */
export interface ScopeCheckEntry { id: string; at: number; message: string; result: ScopeCheckResult }
export interface ScopeState { lock: ScopeLock; checks: ScopeCheckEntry[] }

export const LIMITS = { points: 80, statement: 200, quote: 500, message: 20_000, flags: 12 } as const;
