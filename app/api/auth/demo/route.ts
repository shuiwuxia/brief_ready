// POST /api/auth/demo  ->  signs you in to the shared demo account (made-up data only).
// The sign-in screen sends the public demo email and password. A request with no body is also accepted
// (the one-click path and the browser tests); a request with the wrong details is refused.
import { DEMO_EMAIL, DEMO_PASSWORD } from "../../../../lib/demoCredentials";
import { COOKIE, DEMO_TTL, cookieHeader, createSessionValue } from "../../../../server/session";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const text = await request.text().catch(() => "");
  if (text.trim()) {
    let body: { email?: unknown; password?: unknown } | null = null;
    try { body = JSON.parse(text.slice(0, 2000)); } catch { /* handled below */ }
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (email !== DEMO_EMAIL || password !== DEMO_PASSWORD) {
      return Response.json({ ok: false, error: "That isn't the demo login. Use the email and password shown on this page." }, { status: 401 });
    }
  }
  const v = createSessionValue({ kind: "demo", name: "Demo account" }, DEMO_TTL);
  if (!v) return Response.json({ ok: false, error: "Sign-in isn't set up on this server yet (AUTH_SECRET is missing)." }, { status: 503 });
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "set-cookie": cookieHeader(COOKIE, v, DEMO_TTL) } });
}
