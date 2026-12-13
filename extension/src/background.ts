// Talks to the BriefReady server for the page. Content scripts cannot call other sites directly,
// so they send a message here. Only two paths are allowed, and nothing is stored.
import { API_BASE_KEY, DEFAULT_API_BASE, cleanBase } from "./config";

const ALLOWED = new Set(["/api/audit", "/api/scope-check"]);

async function baseUrl(): Promise<string> {
  const saved = ((await chrome.storage.sync.get(API_BASE_KEY).catch(() => ({} as Record<string, unknown>))) as Record<string, unknown>)[API_BASE_KEY];
  return (typeof saved === "string" ? cleanBase(saved) : null) ?? DEFAULT_API_BASE;
}

async function call(path: string, body: unknown): Promise<unknown> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 70_000);
  try {
    const res = await fetch((await baseUrl()) + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal, cache: "no-store" });
    try {
      const data: unknown = await res.json();
      if (typeof data === "object" && data !== null && "ok" in data) return data;
    } catch { /* not JSON */ }
    return { ok: false, error: "The server sent an unexpected answer. Please try again.", status: res.status };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    return { ok: false, status: 0, error: aborted ? "This is taking too long. Please try again." : "We couldn't reach BriefReady. Check your connection, or the server address on the extension's options page." };
  } finally { clearTimeout(timer); }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const m = message as { type?: string; path?: string; body?: unknown };
  if (m?.type !== "api" || typeof m.path !== "string" || !ALLOWED.has(m.path)) return false;
  void call(m.path, m.body).then(sendResponse);
  return true; // the answer comes later
});

// Clicking the toolbar icon opens or closes the panel on the current page.
chrome.action.onClicked.addListener((tab) => {
  if (tab.id !== undefined) void chrome.tabs.sendMessage(tab.id, { type: "toggle" }).catch(() => { /* a page the extension does not run on */ });
});
