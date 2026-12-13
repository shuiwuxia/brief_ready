// GET /api/auth/google  ->  sends the browser to Google's sign-in page.
import { authUrl, googleConfig } from "../../../../server/google";
import { STATE_COOKIE, cookieHeader, newState } from "../../../../server/session";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const origin = new URL(request.url).origin;
  const cfg = googleConfig();
  if (!cfg) return Response.redirect(`${origin}/?auth=google-not-set-up`, 302);
  const state = newState();
  return new Response(null, { status: 302, headers: { location: authUrl(origin, state, cfg.id), "set-cookie": cookieHeader(STATE_COOKIE, state, 600) } });
}
