"use client";
// Browser-side call for the scope-creep alarm. Has a timeout and always returns a plain-language error.
import type { ScopeApiResponse } from "../scope/handler";
import type { ScopeLock } from "../scope/types";

export async function requestScopeCheck(lock: ScopeLock, message: string, maskPII: boolean): Promise<ScopeApiResponse> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 70_000);
  try {
    const res = await fetch("/api/scope-check", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lock, message, maskPII }),
      signal: ctl.signal, cache: "no-store",
    });
    let data: unknown = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    if (typeof data === "object" && data !== null && "ok" in data) return data as ScopeApiResponse;
    return { ok: false, error: "The server sent an unexpected answer. Please try again.", status: res.status };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    return { ok: false, status: 0, error: aborted ? "This is taking too long. Please try again." : "We couldn't reach the BriefReady server. Check your internet connection and try again." };
  } finally {
    clearTimeout(timer);
  }
}
