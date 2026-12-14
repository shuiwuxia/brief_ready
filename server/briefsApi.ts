// Saved briefs for people signed in with Google, so their work follows them to another device.
// The browser stays the first home of every brief; this is a copy. Demo accounts are never synced.
import { createHash } from "node:crypto";
import { dbConfigured, getDb, type Db } from "./db";
import { jsonError, readJsonLimited, visitorKey } from "./http";
import { checkRate } from "./rateLimit";
import { COOKIE, parseCookies, readSessionValue } from "./session";

export const MAX_BRIEFS = 20;
export const MAX_BRIEF_BYTES = 300_000;
const noStore = { "Cache-Control": "no-store" };

/** The signed-in Google user's anonymous key (a hash of their verified email), or null. */
export function syncUserHash(request: Request): string | null {
  const user = readSessionValue(parseCookies(request.headers.get("cookie"))[COOKIE]);
  if (!user || user.kind !== "google" || !user.email) return null;
  return createHash("sha256").update("briefready:user:" + user.email.toLowerCase()).digest("hex").slice(0, 40);
}

/** Accept only a plausible saved brief; the browser's own copy stays the source of truth. */
export function validBrief(v: unknown): v is { id: string; updatedAt: number; version: 1 } & Record<string, unknown> {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return s.version === 1 && typeof s.id === "string" && /^[\w-]{1,64}$/.test(s.id)
    && typeof s.message === "string" && s.message.length <= 60_000
    && typeof s.updatedAt === "number" && Number.isFinite(s.updatedAt)
    && Array.isArray(s.replies) && typeof s.preScan === "object" && s.preScan !== null;
}

type Ctx = { db: Db; user: string };
async function guard(request: Request, fn: (c: Ctx) => Promise<Response>): Promise<Response> {
  const user = syncUserHash(request);
  if (!user) return Response.json({ ok: false, error: "Sign in with Google to keep your briefs on every device.", status: 401, code: "not-synced" }, { status: 401 });
  if (!dbConfigured()) return Response.json({ ok: false, error: "Saving to your account isn't switched on for this site.", status: 503, code: "no-db" }, { status: 503 });
  try {
    const db = await getDb();
    if (!db) return Response.json({ ok: false, error: "Saving to your account isn't switched on for this site.", status: 503, code: "no-db" }, { status: 503 });
    return await fn({ db, user });
  } catch (e) {
    console.error("[briefs] database error:", e instanceof Error ? e.message : e);
    return jsonError(503, "Your briefs couldn't be reached just now. They are still saved on this device.");
  }
}

async function limit(request: Request, user: string, name: string, max: number): Promise<Response | null> {
  const r = await checkRate(`briefs:${name}:${user}:${visitorKey(request)}`, max, 3600);
  if (r.ok) return null;
  return jsonError(429, "Too many saves at once. Your briefs are still saved on this device.", { "Retry-After": String(r.retryAfterSec) });
}

export async function handleListBriefs(request: Request): Promise<Response> {
  return guard(request, async ({ db, user }) => {
    const limited = await limit(request, user, "list", 120);
    if (limited) return limited;
    const { rows } = await db.query("SELECT data FROM saved_briefs WHERE user_hash = $1 ORDER BY updated_at DESC LIMIT $2", [user, MAX_BRIEFS]);
    return Response.json({ ok: true, sessions: rows.map((r) => r.data) }, { headers: noStore });
  });
}

export async function handleSaveBrief(request: Request): Promise<Response> {
  return guard(request, async ({ db, user }) => {
    const read = await readJsonLimited(request, MAX_BRIEF_BYTES + 2_000);
    if (!read.ok) return jsonError(read.status, read.error);
    const limited = await limit(request, user, "save", 600);
    if (limited) return limited;
    const session = (read.body as { session?: unknown } | null)?.session;
    if (!validBrief(session)) return jsonError(400, "That brief couldn't be saved.");
    const json = JSON.stringify(session);
    if (Buffer.byteLength(json) > MAX_BRIEF_BYTES) return jsonError(413, "That brief is too large to keep on your account.");
    // A newer copy is never overwritten by an older one, so two devices can't undo each other's work.
    await db.query(
      `INSERT INTO saved_briefs (user_hash, id, data, updated_at) VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (user_hash, id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at
       WHERE saved_briefs.updated_at <= EXCLUDED.updated_at`,
      [user, session.id, json, Math.floor(session.updatedAt)],
    );
    await db.query(
      `DELETE FROM saved_briefs WHERE user_hash = $1 AND id NOT IN
       (SELECT id FROM saved_briefs WHERE user_hash = $1 ORDER BY updated_at DESC LIMIT $2)`,
      [user, MAX_BRIEFS],
    );
    return Response.json({ ok: true }, { headers: noStore });
  });
}

export async function handleClearBriefs(request: Request): Promise<Response> {
  return guard(request, async ({ db, user }) => {
    const limited = await limit(request, user, "clear", 30);
    if (limited) return limited;
    await db.query("DELETE FROM saved_briefs WHERE user_hash = $1", [user]);
    return Response.json({ ok: true }, { headers: noStore });
  });
}
