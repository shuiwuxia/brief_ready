"use client";
// Browser-side calls for client answer links. Every call has a timeout and returns a plain-language error.
import type { StoredAnswer } from "../server/links";

type Fail = { ok: false; error: string; status: number; code?: string };
export type Result<T> = ({ ok: true } & T) | Fail;

async function call<T>(url: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<Result<T>> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal, cache: "no-store" });
    let data: unknown = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    if (typeof data === "object" && data !== null && "ok" in data) {
      const d = data as { ok: boolean; error?: string; code?: string };
      if (d.ok) return data as Result<T>;
      return { ok: false, error: d.error ?? "Something went wrong. Please try again.", status: res.status, code: d.code };
    }
    return { ok: false, error: "The server sent an unexpected answer. Please try again.", status: res.status };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    return { ok: false, status: 0, error: aborted ? "This is taking too long. Please try again." : "We couldn't reach the server. Check your internet connection and try again." };
  } finally {
    clearTimeout(timer);
  }
}

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export interface Health { db: "connected" | "not-configured" | "error"; llm: string; features: { answerLinks: boolean } }
export const getHealth = () => call<Health>("/api/health", {}, 8000);

export const createAnswerLink = (from: string, questions: { id: string; text: string; decisionId: string | null }[]) =>
  call<{ id: string; ownerKey: string; expiresAt: number }>("/api/links", json({ from, questions }));

export const getOwnerResult = (id: string, ownerKey: string) =>
  call<{ status: "open" | "answered" | "expired" | "revoked"; answeredAt: number | null; answers: StoredAnswer[] }>(
    `/api/links/${encodeURIComponent(id)}/result`, { headers: { "x-owner-key": ownerKey } }, 10_000);

export const revokeAnswerLink = (id: string, ownerKey: string) =>
  call<Record<string, never>>(`/api/links/${encodeURIComponent(id)}`, { method: "DELETE", headers: { "x-owner-key": ownerKey } });

export interface PublicQuestion { id: string; text: string; kind: "text" | "date" | "money" | "choice"; options?: string[]; label: string; hint?: string }
export type PublicLink =
  | { state: "open"; from: string; questions: PublicQuestion[]; expiresAt: number }
  | { state: "answered" }
  | { state: "expired" }
  | { state: "gone" };
export const getPublicLink = (id: string) => call<PublicLink>(`/api/links/${encodeURIComponent(id)}`, {}, 12_000);

export const submitAnswers = (id: string, answers: unknown[]) =>
  call<Record<string, never>>(`/api/links/${encodeURIComponent(id)}/answer`, json({ answers }), 20_000);
