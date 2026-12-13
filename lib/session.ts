// A "session" is one client request: the message, any replies, the model's answer and the user's own work.
// The audit itself is never stored; it is rebuilt from these parts, so it always matches the code.
import { assemble } from "../stage3/assemble";
import { targetForItem, targetKey } from "../stage3/confirmations";
import type { ScopeState } from "../scope/types";
import type {
  AuditResult, ExtractionResponse, PreScanResult, UserConfirmation, VerifiedItem,
} from "../stage3/types";

export interface Reply { label: string; text: string; /** Set when the reply came from a client answer link. */ linkId?: string }

/** The answer link the owner created for this request (one at a time). */
export interface AnswerLinkRef {
  id: string;
  /** Secret that lets this browser read the answers. Never shown or shared. */
  ownerKey: string;
  createdAt: number;
  expiresAt: number;
  status: "open" | "answered" | "expired" | "revoked";
  /** The client's answers, kept until they are added to the conversation. */
  answers?: { label: string; display: string }[];
  /** True once the answers were added to the conversation and re-checked. */
  applied?: boolean;
  /** True if adding them failed; the owner can retry with a button. */
  applyFailed?: boolean;
}

export interface Session {
  version: 1;
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  message: string;
  replies: Reply[];
  maskPII: boolean;
  mode: "ok" | "degraded";
  notice: string | null;
  hidden: { emails: number; phones: number };
  extraction: ExtractionResponse | null;
  preScan: PreScanResult;
  confirmations: UserConfirmation[];
  /** Brief text edits, keyed by itemKey(). */
  briefEdits: Record<string, string>;
  /** Ticked checklist tasks, keyed by itemKey(). */
  checklistDone: Record<string, boolean>;
  /** Questions the user unticked, keyed by questionKey(). */
  excludedQuestions: string[];
  answerLink?: AnswerLinkRef;
  /** The scope the owner locked as agreed, and every later message checked against it. */
  scope?: ScopeState;
}

const EMPTY: ExtractionResponse = { items: [], vagueTerms: [], questions: [] };

export function replyDivider(label: string): string {
  return `\n\n--- Client reply (${label}) ---\n`;
}

/** The text every position refers to: the message plus each reply after a divider. */
export function fullText(s: Pick<Session, "message" | "replies">): string {
  return s.message + s.replies.map((r) => replyDivider(r.label) + r.text).join("");
}

/** Where each bubble (the message, then each reply) sits inside fullText(). Dividers are skipped. */
export interface ThreadPart { label: string; start: number; end: number }

export function threadParts(s: Pick<Session, "message" | "replies">): ThreadPart[] {
  const parts: ThreadPart[] = [{ label: "First message", start: 0, end: s.message.length }];
  let pos = s.message.length;
  for (const r of s.replies) {
    pos += replyDivider(r.label).length;
    parts.push({ label: `Reply, ${r.label}`, start: pos, end: pos + r.text.length });
    pos += r.text.length;
  }
  return parts;
}

export function computeAudit(s: Session): AuditResult {
  return assemble({
    originalText: fullText(s),
    extraction: s.extraction ?? EMPTY,
    preScan: s.preScan,
    userConfirmations: s.confirmations,
  });
}

/** A key for an item that survives a re-run (ids like "d1" can shift when a reply is added). */
export function itemKey(item: VerifiedItem): string {
  const t = targetForItem(item);
  return t ? targetKey(t) : `id:${item.id}`;
}

export function questionKey(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const GREETING = /^(hi|hello|hey|hiya|dear|greetings|good (morning|afternoon|evening)|namaste)\b[^.!?\n]{0,30}[,!.]?\s*$/i;

/** A short title for the request: the first real sentence, skipping greetings like "Hi there,". */
export function makeTitle(message: string): string {
  // An email pasted with its headers: the subject line is the best title.
  const subject = /^subject:[ \t]*(.+)$/im.exec(message)?.[1]?.replace(/^((re|fwd?):\s*)+/i, "").trim();
  if (subject) return subject.length > 60 ? `${subject.slice(0, 57)}…` : subject;
  const lines = message.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
  while (lines.length > 1 && GREETING.test(lines[0] ?? "")) lines.shift();
  let flat = lines.join(" ").replace(/\s+/g, " ").trim();
  flat = flat.replace(/^(hi|hello|hey|dear)( there| team| all)?[,!]\s+/i, "");
  return flat.length > 60 ? `${flat.slice(0, 57)}…` : flat || "Untitled request";
}

export function todayLabel(now: Date = new Date()): string {
  return now.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function newId(): string {
  const c = globalThis.crypto;
  return c && "randomUUID" in c ? c.randomUUID() : `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** How many of the user's brief edits and ticks no longer match any point (e.g. after a re-run). */
export function orphanedEdits(s: Session, audit: AuditResult): number {
  const keys = new Set(audit.items.map(itemKey));
  const edited = [...Object.keys(s.briefEdits), ...Object.keys(s.checklistDone).filter((k) => s.checklistDone[k])];
  return new Set(edited.filter((k) => !keys.has(k))).size;
}
