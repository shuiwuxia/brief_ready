// HTTP layer for answer links. Route files stay thin; everything here is testable with plain Requests.
import { dbConfigured, getDb } from "./db";
import { jsonError, readJsonLimited, visitorKey } from "./http";
import { checkRate } from "./rateLimit";
import { createLink, getOwnerResult, getPublicLink, revokeLink, submitAnswers, validateCreate, validId } from "./links";

const NOT_SET_UP = "Answer links aren't switched on for this site yet.";
const BUSY = "The answer link service is busy. Please try again in a moment.";

async function withDb<T>(fn: (db: NonNullable<Awaited<ReturnType<typeof getDb>>>) => Promise<Response>): Promise<Response> {
  if (!dbConfigured()) return Response.json({ ok: false, error: NOT_SET_UP, status: 503, code: "no-db" }, { status: 503 });
  try {
    const db = await getDb();
    if (!db) return Response.json({ ok: false, error: NOT_SET_UP, status: 503, code: "no-db" }, { status: 503 });
    return await fn(db);
  } catch (e) {
    console.error("[links] database error:", e instanceof Error ? e.message : e);
    return jsonError(503, BUSY);
  }
}

async function limit(request: Request, name: string, max: number, windowSec: number): Promise<Response | null> {
  const r = await checkRate(`links:${name}:${visitorKey(request)}`, max, windowSec);
  if (r.ok) return null;
  return jsonError(429, `You're going a bit fast. Please wait ${r.retryAfterSec} second${r.retryAfterSec === 1 ? "" : "s"} and try again.`, { "Retry-After": String(r.retryAfterSec) });
}

const ownerKeyOf = (request: Request) => request.headers.get("x-owner-key")?.trim() ?? "";
const noStore = { "Cache-Control": "no-store" };

export async function handleCreateLink(request: Request): Promise<Response> {
  return withDb(async (db) => {
    const read = await readJsonLimited(request, 60_000);
    if (!read.ok) return jsonError(read.status, read.error);
    const limited = await limit(request, "create", 20, 3600);
    if (limited) return limited;
    const v = validateCreate(read.body);
    if (!v.ok) return jsonError(400, v.error);
    const made = await createLink(db, v);
    return Response.json({ ok: true, ...made }, { status: 201, headers: noStore });
  });
}

export async function handleGetPublic(request: Request, id: string): Promise<Response> {
  return withDb(async (db) => {
    const limited = await limit(request, "view", 120, 3600);
    if (limited) return limited;
    const link = await getPublicLink(db, id);
    return Response.json({ ok: true, ...link }, { headers: noStore });
  });
}

export async function handleAnswer(request: Request, id: string): Promise<Response> {
  return withDb(async (db) => {
    const read = await readJsonLimited(request, 60_000);
    if (!read.ok) return jsonError(read.status, read.error);
    const limited = await limit(request, "answer", 40, 3600);
    if (limited) return limited;
    const r = await submitAnswers(db, id, read.body);
    switch (r.state) {
      case "ok": return Response.json({ ok: true }, { headers: noStore });
      case "answered": return Response.json({ ok: false, error: "These answers were already sent. Thank you!", status: 409, code: "answered" }, { status: 409 });
      case "expired": return Response.json({ ok: false, error: "This link has expired. Please ask for a new one.", status: 410, code: "expired" }, { status: 410 });
      case "gone": return Response.json({ ok: false, error: "This link is no longer available.", status: 404, code: "gone" }, { status: 404 });
      case "invalid": return jsonError(400, r.error);
    }
  });
}

export async function handleOwnerResult(request: Request, id: string): Promise<Response> {
  return withDb(async (db) => {
    const limited = await limit(request, "result", 1500, 3600);
    if (limited) return limited;
    const result = await getOwnerResult(db, id, ownerKeyOf(request));
    if (!result) return jsonError(404, "This link was not found.");
    return Response.json({ ok: true, ...result }, { headers: noStore });
  });
}

export async function handleRevoke(request: Request, id: string): Promise<Response> {
  return withDb(async (db) => {
    if (!validId(id)) return jsonError(404, "This link was not found.");
    const ok = await revokeLink(db, id, ownerKeyOf(request));
    return ok ? Response.json({ ok: true }, { headers: noStore }) : jsonError(404, "This link was not found.");
  });
}
