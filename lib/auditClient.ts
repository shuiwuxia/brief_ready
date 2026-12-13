"use client";
// Browser-side call for the main check. Has a timeout and always returns a plain-language error.
import type { AuditApiResponse } from "../app/api/audit/handler";

export async function requestAudit(text: string, maskPII: boolean): Promise<AuditApiResponse> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 70_000);
  try {
    const res = await fetch("/api/audit", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, maskPII }),
      signal: ctl.signal, cache: "no-store",
    });
    let data: unknown = null;
    try { data = await res.json(); } catch { /* not JSON (for example a platform timeout page) */ }
    if (typeof data === "object" && data !== null && "ok" in data) return data as AuditApiResponse;
    return { ok: false, error: res.status === 504 || res.status === 502
      ? "The check took too long on the server. Please try again."
      : "The server sent an unexpected answer. Try again.", status: res.status };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    return { ok: false, status: 0, error: aborted
      ? "This is taking too long. Please try again."
      : "We couldn't reach the BriefReady server. Check your internet connection, then try again." };
  } finally {
    clearTimeout(timer);
  }
}
