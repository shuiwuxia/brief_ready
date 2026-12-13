// Client answer links: create, read, answer once, hand the answers back to the owner.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Db } from "./db";
import {
  MAX_QUESTION_CHARS, MAX_QUESTIONS, cleanText, renderAnswer, specFor,
  type AnswerKind, type RawAnswer,
} from "../lib/answerKinds";

export interface StoredQuestion { id: string; text: string; kind: AnswerKind; options?: string[]; label: string; hint?: string }
export interface StoredAnswer { questionId: string; label: string; display: string; unsure: boolean }

const token = (bytes: number) => randomBytes(bytes).toString("base64url");
const hashKey = (k: string) => createHash("sha256").update(k).digest("hex");
const ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function validId(id: unknown): id is string {
  return typeof id === "string" && ID_RE.test(id);
}

export function ttlDays(): number {
  const n = Number(process.env.LINK_TTL_DAYS);
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 60) : 14;
}

// ---------------------------------------------------------------- create
export type CreateInput = { ok: true; from: string; questions: StoredQuestion[] } | { ok: false; error: string };

/** Validate what the owner's browser sent. The input kind is decided here, never taken from the client. */
export function validateCreate(body: unknown): CreateInput {
  if (typeof body !== "object" || body === null) return { ok: false, error: "Send the questions as JSON." };
  const b = body as Record<string, unknown>;
  const list = b.questions;
  if (!Array.isArray(list) || list.length === 0) return { ok: false, error: "Choose at least one question first." };
  if (list.length > MAX_QUESTIONS) return { ok: false, error: `Please choose at most ${MAX_QUESTIONS} questions.` };
  const questions: StoredQuestion[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of list.entries()) {
    if (typeof raw !== "object" || raw === null) return { ok: false, error: "A question was not valid." };
    const q = raw as Record<string, unknown>;
    const text = cleanText(q.text);
    if (!text) return { ok: false, error: "A question was empty." };
    if (text.length > MAX_QUESTION_CHARS) return { ok: false, error: "A question is too long." };
    let id = typeof q.id === "string" && /^[\w-]{1,40}$/.test(q.id) ? q.id : `q${i + 1}`;
    if (seen.has(id)) id = `q${i + 1}-${i}`;
    seen.add(id);
    const decisionId = typeof q.decisionId === "string" ? q.decisionId : null;
    const spec = specFor(decisionId);
    questions.push({ id, text, kind: spec.kind, options: spec.options, label: spec.label, hint: spec.hint });
  }
  return { ok: true, from: cleanText(b.from).slice(0, 60), questions };
}

export async function createLink(db: Db, input: { from: string; questions: StoredQuestion[] }, nowMs = Date.now()) {
  const id = token(16);
  const ownerKey = token(24);
  const expiresAt = new Date(nowMs + ttlDays() * 86_400_000);
  await db.query(
    `INSERT INTO answer_links (id, owner_hash, from_name, questions, status, expires_at)
     VALUES ($1, $2, $3, $4::jsonb, 'open', $5)`,
    [id, hashKey(ownerKey), input.from, JSON.stringify(input.questions), expiresAt.toISOString()],
  );
  if (Math.random() < 0.05) void db.query("DELETE FROM answer_links WHERE expires_at < now() - interval '30 days'").catch(() => {});
  return { id, ownerKey, expiresAt: expiresAt.getTime() };
}

// ---------------------------------------------------------------- read
type Row = { status: string; from_name: string; questions: unknown; answers: unknown; expires_at: string | Date; answered_at: string | Date | null; owner_hash: string };

async function load(db: Db, id: string): Promise<Row | null> {
  const r = await db.query(
    "SELECT status, from_name, questions, answers, expires_at, answered_at, owner_hash FROM answer_links WHERE id = $1",
    [id],
  );
  return (r.rows[0] as unknown as Row | undefined) ?? null;
}

function stateOf(row: Row, nowMs: number): "open" | "answered" | "expired" | "revoked" {
  if (row.status === "answered") return "answered";
  if (row.status === "revoked") return "revoked";
  return new Date(row.expires_at).getTime() <= nowMs ? "expired" : "open";
}

const asJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

/** What the client's page may see. No answers, nothing about the owner's session. */
export async function getPublicLink(db: Db, id: string, nowMs = Date.now()) {
  const row = validId(id) ? await load(db, id) : null;
  if (!row || row.status === "revoked") return { state: "gone" as const };
  const state = stateOf(row, nowMs);
  if (state === "expired") return { state: "expired" as const };
  if (state === "answered") return { state: "answered" as const };
  return { state: "open" as const, from: row.from_name, questions: asJson<StoredQuestion[]>(row.questions), expiresAt: new Date(row.expires_at).getTime() };
}

// ---------------------------------------------------------------- answer (once)
export type SubmitResult =
  | { state: "ok" }
  | { state: "answered" | "expired" | "gone" }
  | { state: "invalid"; error: string };

export async function submitAnswers(db: Db, id: string, body: unknown, now = new Date()): Promise<SubmitResult> {
  const row = validId(id) ? await load(db, id) : null;
  if (!row || row.status === "revoked") return { state: "gone" };
  const state = stateOf(row, now.getTime());
  if (state === "revoked") return { state: "gone" };
  if (state !== "open") return { state };

  const list = typeof body === "object" && body !== null ? (body as Record<string, unknown>).answers : null;
  if (!Array.isArray(list)) return { state: "invalid", error: "Send the answers as JSON." };
  const questions = asJson<StoredQuestion[]>(row.questions);
  const byId = new Map(questions.map((q) => [q.id, q]));
  const stored: StoredAnswer[] = [];
  const done = new Set<string>();
  for (const item of list) {
    if (typeof item !== "object" || item === null) return { state: "invalid", error: "An answer was not valid." };
    const raw = item as RawAnswer;
    const q = byId.get(String(raw.questionId));
    if (!q || done.has(q.id)) return { state: "invalid", error: "An answer did not match a question." };
    done.add(q.id);
    const r = renderAnswer(q, raw, now);
    if (!r.ok) return { state: "invalid", error: `${q.label}: ${r.error}` };
    if (!r.skipped) {
      const index = questions.findIndex((x) => x.id === q.id) + 1;
      stored.push({ questionId: q.id, label: q.label === "Other" ? `Question ${index}` : q.label, display: r.display, unsure: r.unsure });
    }
  }
  if (stored.length === 0) return { state: "invalid", error: "Please answer at least one question, or tick “Not sure yet”." };

  // Atomic: only one submission can win, even if the button is pressed twice.
  const upd = await db.query(
    `UPDATE answer_links SET answers = $2::jsonb, status = 'answered', answered_at = now()
     WHERE id = $1 AND status = 'open' AND expires_at > now() RETURNING id`,
    [id, JSON.stringify(stored)],
  );
  if (upd.rows.length === 1) return { state: "ok" };
  const again = await load(db, id);
  return { state: again ? (stateOf(again, now.getTime()) === "expired" ? "expired" : "answered") : "gone" };
}

// ---------------------------------------------------------------- owner side
function ownerMatches(row: Row, ownerKey: string): boolean {
  const a = Buffer.from(hashKey(ownerKey));
  const b = Buffer.from(row.owner_hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function getOwnerResult(db: Db, id: string, ownerKey: string, nowMs = Date.now()) {
  const row = validId(id) && ownerKey ? await load(db, id) : null;
  if (!row || !ownerMatches(row, ownerKey)) return null;
  const status = stateOf(row, nowMs);
  return {
    status,
    answeredAt: row.answered_at ? new Date(row.answered_at).getTime() : null,
    answers: status === "answered" ? asJson<StoredAnswer[]>(row.answers) : [],
  };
}

export async function revokeLink(db: Db, id: string, ownerKey: string): Promise<boolean> {
  const row = validId(id) && ownerKey ? await load(db, id) : null;
  if (!row || !ownerMatches(row, ownerKey)) return false;
  await db.query("UPDATE answer_links SET status = 'revoked' WHERE id = $1 AND status = 'open'", [id]);
  return true;
}
