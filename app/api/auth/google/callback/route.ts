// GET /api/auth/google/callback  ->  Google sends the person back here with a one-time code.
import { exchangeCode, googleConfig, profileFromIdToken } from "../../../../../server/google";
import { COOKIE, GOOGLE_TTL, STATE_COOKIE, clearCookieHeader, cookieHeader, createSessionValue, parseCookies } from "../../../../../server/session";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const origin = url.origin;
  const back = (code: string, extra?: string) => {
    const h = new Headers({ location: `${origin}/?auth=${code}` });
    h.append("set-cookie", clearCookieHeader(STATE_COOKIE));
    if (extra) h.append("set-cookie", extra);
    return new Response(null, { status: 302, headers: h });
  };
  const cfg = googleConfig();
  if (!cfg) return back("google-not-set-up");
  if (url.searchParams.get("error")) return back("cancelled");
  const state = url.searchParams.get("state"), code = url.searchParams.get("code");
  const saved = parseCookies(request.headers.get("cookie"))[STATE_COOKIE];
  if (!state || !saved || state !== saved || !code) return back("failed");
  try {
    const idToken = await exchangeCode(code, origin, cfg);
    const profile = idToken ? profileFromIdToken(idToken, cfg.id) : null;
    if (!profile) return back("failed");
    const v = createSessionValue({ kind: "google", name: profile.name, email: profile.email, picture: profile.picture }, GOOGLE_TTL);
    if (!v) return back("no-secret");
    const h = new Headers({ location: `${origin}/` });
    h.append("set-cookie", clearCookieHeader(STATE_COOKIE));
    h.append("set-cookie", cookieHeader(COOKIE, v, GOOGLE_TTL));
    return new Response(null, { status: 302, headers: h });
  } catch (e) {
    console.error("[auth] google callback failed:", e instanceof Error ? e.message : e);
    return back("failed");
  }
}
