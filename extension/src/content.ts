// Runs on Gmail and WhatsApp Web. Mounts the BriefReady panel. It never reads the page: the person pastes the client's message.
import { mountPanel } from "../../extcore/panel";
import type { PanelApi, PanelStore, Site, ThreadState } from "../../extcore/types";
import { API_BASE_KEY, DEFAULT_API_BASE, cleanBase } from "./config";

declare global { interface Window { __briefreadyMounted?: boolean } }

const site: Site | null = location.hostname === "mail.google.com" ? { id: "gmail", label: "Gmail" }
  : location.hostname === "web.whatsapp.com" ? { id: "whatsapp", label: "WhatsApp Web" } : null;

async function send(path: string, body: unknown): Promise<never> {
  const failure = { ok: false, status: 0, error: "We couldn't reach BriefReady. Reload the page and try again." };
  try { return (await chrome.runtime.sendMessage({ type: "api", path, body })) as never; }
  catch { return failure as never; } // the extension was updated or reloaded while this page stayed open
}

const api: PanelApi = {
  audit: (text) => send("/api/audit", { text, maskPII: true }),
  scopeCheck: (lock, message) => send("/api/scope-check", { lock, message, maskPII: true }),
};

const store: PanelStore = {
  async get(key) {
    const k = `state:${key}`;
    const v = (await chrome.storage.local.get(k))[k];
    return typeof v === "object" && v !== null ? (v as ThreadState) : null;
  },
  async set(key, state) { await chrome.storage.local.set({ [`state:${key}`]: state }); },
};

async function appUrl(): Promise<string> {
  const saved = ((await chrome.storage.sync.get(API_BASE_KEY).catch(() => ({} as Record<string, unknown>))) as Record<string, unknown>)[API_BASE_KEY];
  return (typeof saved === "string" ? cleanBase(saved) : null) ?? DEFAULT_API_BASE;
}

if (site && !window.__briefreadyMounted) {
  window.__briefreadyMounted = true;
  void appUrl().then((url) => {
    const panel = mountPanel({ site, api, store, appUrl: url });
    chrome.runtime.onMessage.addListener((message) => {
      if ((message as { type?: string })?.type === "toggle") panel.toggle();
    });
  });
}
