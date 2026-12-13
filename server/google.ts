// Sign in with Google (OAuth 2.0 authorization-code flow), done by hand so it needs no extra packages.
export function googleConfig(): { id: string; secret: string } | null {
  const id = process.env.GOOGLE_CLIENT_ID?.trim(), secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

export function redirectUri(origin: string): string { return `${origin}/api/auth/google/callback`; }

export function authUrl(origin: string, state: string, clientId: string): string {
  const q = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri(origin), response_type: "code", scope: "openid email profile",
    state, prompt: "select_account", access_type: "online",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export interface GoogleProfile { name: string; email: string; picture?: string }

/** Reads the id_token Google returned directly to us over HTTPS and checks audience, issuer, expiry and verified email. */
export function profileFromIdToken(idToken: string, clientId: string, now = Date.now()): GoogleProfile | null {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>;
    if (p.aud !== clientId) return null;
    if (p.iss !== "https://accounts.google.com" && p.iss !== "accounts.google.com") return null;
    if (typeof p.exp !== "number" || p.exp * 1000 < now) return null;
    if (p.email_verified !== true || typeof p.email !== "string") return null;
    const name = typeof p.name === "string" && p.name.trim() ? p.name.trim() : p.email.split("@")[0];
    return { name, email: p.email, picture: typeof p.picture === "string" ? p.picture : undefined };
  } catch { return null; }
}

export async function exchangeCode(code: string, origin: string, cfg: { id: string; secret: string }): Promise<string | null> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ code, client_id: cfg.id, client_secret: cfg.secret, redirect_uri: redirectUri(origin), grant_type: "authorization_code" }),
  });
  if (!res.ok) return null;
  const j = (await res.json()) as { id_token?: unknown };
  return typeof j.id_token === "string" ? j.id_token : null;
}
