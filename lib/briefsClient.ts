"use client";
// Browser-side copy of saved briefs for people signed in with Google. Every call is best effort:
// if it fails the briefs simply stay on this device, which is where they always are first.
import type { Session } from "./session";

async function call(url: string, init: RequestInit, timeoutMs = 10_000): Promise<unknown | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal, cache: "no-store" });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The briefs saved on the account, or null if they couldn't be reached. */
export async function pullBriefs(): Promise<Session[] | null> {
  const data = (await call("/api/briefs", {})) as { ok?: boolean; sessions?: unknown } | null;
  return data?.ok && Array.isArray(data.sessions) ? (data.sessions as Session[]) : null;
}

export async function pushBrief(session: Session): Promise<boolean> {
  const data = (await call("/api/briefs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ session }) })) as { ok?: boolean } | null;
  return Boolean(data?.ok);
}

export async function clearBriefsOnAccount(): Promise<boolean> {
  const data = (await call("/api/briefs", { method: "DELETE" })) as { ok?: boolean } | null;
  return Boolean(data?.ok);
}
