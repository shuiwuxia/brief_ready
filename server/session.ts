// Signed cookie sessions. No database needed: the cookie holds who you are and is signed with AUTH_SECRET.
// "demo" sessions come from the Demo account button; "google" sessions come from Sign in with Google.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const COOKIE = "br_session";
export const STATE_COOKIE = "br_oauth_state";

export type SessionUser = { kind: "demo" | "google"; name: string; email?: string; picture?: string };
interface Payload extends SessionUser { exp: number }

const DEV_SECRET = "briefready-dev-only-secret-do-not-use-in-production";

/** The signing secret. Required in production; a fixed dev value is used only outside production. */
export function secret(): string | null {
  const s = process.env.AUTH_SECRET?.trim();
  if (s && s.length >= 16) return s;
  return process.env.NODE_ENV === "production" ? null : DEV_SECRET;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (body: string, key: string) => createHmac("sha256", key).update(body).digest("base64url");

export function createSessionValue(user: SessionUser, ttlSec: number, now = Date.now(), key = secret()): string | null {
  if (!key) return null;
  const payload: Payload = { ...user, exp: Math.floor(now / 1000) + ttlSec };
  const body = b64(JSON.stringify(payload));
  return `${body}.${sign(body, key)}`;
}

export function readSessionValue(value: string | undefined | null, now = Date.now(), key = secret()): SessionUser | null {
  if (!value || !key) return null;
  const dot = value.indexOf(".");
  if (dot < 1) return null;
  const body = value.slice(0, dot), mac = value.slice(dot + 1);
  const expected = sign(body, key);
  const a = Buffer.from(mac), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<Payload>;
    if (typeof p.exp !== "number" || p.exp * 1000 < now) return null;
    if (p.kind !== "demo" && p.kind !== "google") return null;
    if (typeof p.name !== "string") return null;
    return { kind: p.kind, name: p.name.slice(0, 80), email: typeof p.email === "string" ? p.email.slice(0, 120) : undefined, picture: typeof p.picture === "string" && p.picture.startsWith("https://") ? p.picture.slice(0, 300) : undefined };
  } catch { return null; }
}

export function cookieHeader(name: string, value: string, maxAgeSec: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}
export const clearCookieHeader = (name: string) => cookieHeader(name, "", 0);

export const newState = () => randomBytes(16).toString("base64url");

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export const DEMO_TTL = 24 * 3600;
export const GOOGLE_TTL = 7 * 24 * 3600;
