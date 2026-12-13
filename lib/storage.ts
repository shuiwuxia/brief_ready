// Saved briefs live only in this browser (localStorage). Nothing is stored on a server.
import type { Session } from "./session";

const SESSIONS = "briefready.v1.sessions";
const CURRENT = "briefready.v1.current";
const MAX_SESSIONS = 20;

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function looksLikeSession(v: unknown): v is Session {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return s.version === 1 && typeof s.id === "string" && typeof s.message === "string"
    && Array.isArray(s.replies) && typeof s.preScan === "object" && s.preScan !== null;
}

export function loadSessions(): Session[] {
  try {
    const raw = store()?.getItem(SESSIONS);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(looksLikeSession) : [];
  } catch {
    return [];
  }
}

/** Save (insert or update) a session. Returns false if the browser refused (e.g. storage full). */
export function saveSession(session: Session): boolean {
  const s = store();
  if (!s) return false;
  const others = loadSessions().filter((x) => x.id !== session.id);
  const next = [session, ...others].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_SESSIONS);
  try {
    s.setItem(SESSIONS, JSON.stringify(next));
    s.setItem(CURRENT, session.id);
    return true;
  } catch {
    return false;
  }
}

export function loadCurrentSession(): Session | null {
  const id = store()?.getItem(CURRENT);
  return id ? loadSessions().find((x) => x.id === id) ?? null : null;
}

export function forgetCurrent(): void {
  try { store()?.removeItem(CURRENT); } catch { /* ignore */ }
}

export function clearAllData(): void {
  const s = store();
  try {
    s?.removeItem(SESSIONS);
    s?.removeItem(CURRENT);
  } catch { /* ignore */ }
}
