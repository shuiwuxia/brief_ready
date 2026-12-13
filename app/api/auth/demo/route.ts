// POST /api/auth/demo  ->  signs you in to the shared demo account (no password, made-up data only).
import { COOKIE, DEMO_TTL, cookieHeader, createSessionValue } from "../../../../server/session";

export const runtime = "nodejs";

export async function POST(): Promise<Response> {
  const v = createSessionValue({ kind: "demo", name: "Demo account" }, DEMO_TTL);
  if (!v) return Response.json({ ok: false, error: "Sign-in isn't set up on this server yet (AUTH_SECRET is missing)." }, { status: 503 });
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "set-cookie": cookieHeader(COOKIE, v, DEMO_TTL) } });
}
