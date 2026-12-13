"use client";
// The demo account's practice mailbox and chat. They are generic apps (no logos, names or branding of any real service)
// that behave like a real inbox and chat: several conversations, reading, replying. The BriefReady panel on them is the
// same panel the Chrome extension adds to Gmail and WhatsApp Web, read through the same code path.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PanelStore, ThreadState } from "../extcore/types";
import { requestAudit } from "../lib/auditClient";
import { requestScopeCheck } from "../lib/scopeClient";
import { AccountMenu, type AccountUser } from "./AccountMenu";

export interface Msg { id: string; from: "client" | "me"; name: string; text: string; time: string }
export interface Thread {
  id: string; title: string; contact: string; email?: string; time: string; unread?: number; messages: Msg[];
  /** Only the main thread: what the client writes next, one at a time. */
  later?: Msg[];
}
export interface PracticeSpec { kind: "mail" | "chat"; threads: Thread[]; mainId: string }

const storeKey = (k: string) => `briefready.practice.${k}`;
const panelStore: PanelStore = {
  async get(key) { try { const v = localStorage.getItem(storeKey(key)); return v ? (JSON.parse(v) as ThreadState) : null; } catch { return null; } },
  async set(key, state) { try { localStorage.setItem(storeKey(key), JSON.stringify(state)); } catch { /* storage blocked */ } },
};

interface ViewState { nextIndex: number; mine: { threadId: string; text: string; time: string }[] }
const viewKey = (kind: string) => `briefready.practice.view.${kind}`;
function loadView(kind: string): ViewState {
  try { const v = JSON.parse(localStorage.getItem(viewKey(kind)) ?? "null") as ViewState | null; if (v && typeof v.nextIndex === "number" && Array.isArray(v.mine)) return v; } catch { /* ignore */ }
  return { nextIndex: 0, mine: [] };
}

const initials = (name: string) => name.replace(/\(.*\)/, "").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const COLORS = ["bg-indigo-100 text-indigo-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-sky-100 text-sky-700"];
const colorFor = (name: string) => COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
function CopyButton({ text, light = false }: { text: string; light?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      try { const t = document.createElement("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0"; document.body.append(t); t.select(); ok = document.execCommand("copy"); t.remove(); } catch { ok = false; }
    }
    setDone(ok); setTimeout(() => setDone(false), 1800);
  }
  return <button type="button" onClick={copy} className={`text-xs font-medium underline-offset-2 hover:underline ${light ? "text-white/80" : "text-accent"}`}>{done ? "Copied" : "Copy"}</button>;
}
const nowTime = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function Avatar({ name, size = 36, me = false }: { name: string; size?: number; me?: boolean }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-full text-xs font-semibold ${me ? "bg-ink text-white" : colorFor(name)}`}>{initials(name)}</span>
  );
}

export default function PracticePage({ spec, user }: { spec: PracticeSpec; user: AccountUser }) {
  const [view, setView] = useState<ViewState>({ nextIndex: 0, mine: [] });
  const [ready, setReady] = useState(false);
  const [activeId, setActiveId] = useState(spec.mainId);
  const [mobileThread, setMobileThread] = useState(true); // on small screens: list or conversation
  const [tipOpen, setTipOpen] = useState(true);
  const [typing, setTyping] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [replying, setReplying] = useState(false);
  const handle = useRef<{ destroy(): void } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const isMail = spec.kind === "mail";
  const main = spec.threads.find((t) => t.id === spec.mainId)!;

  useEffect(() => { setView(loadView(spec.kind)); setReady(true); }, [spec.kind]);
  useEffect(() => { if (ready) try { localStorage.setItem(viewKey(spec.kind), JSON.stringify(view)); } catch { /* ignore */ } }, [view, ready, spec.kind]);

  const mountPanel = useCallback(async () => {
    const { mountPanel: mount } = await import("../extcore/panel");
    handle.current?.destroy();
    handle.current = mount({
      site: { id: spec.kind === "mail" ? "practice-mail" : "practice-chat", label: spec.kind === "mail" ? "the practice mailbox" : "the practice chat" }, store: panelStore, appUrl: window.location.origin, startOpen: false, onOpenChange: setPanelOpen,
      api: { audit: (text) => requestAudit(text, true), scopeCheck: (lock, message) => requestScopeCheck(lock, message, true) },
    });
  }, [spec.kind]);
  useEffect(() => { void mountPanel(); return () => { handle.current?.destroy(); handle.current = null; }; }, [mountPanel]);

  const threads = useMemo(() => spec.threads.map((t) => {
    const later = t.id === spec.mainId ? (t.later ?? []).slice(0, view.nextIndex) : [];
    const mine = view.mine.filter((m) => m.threadId === t.id).map((m, i): Msg => ({ id: `mine-${t.id}-${i}`, from: "me", name: "You", text: m.text, time: m.time }));
    return { ...t, all: [...t.messages, ...later, ...mine] };
  }), [spec, view]);
  const active = threads.find((t) => t.id === activeId) ?? threads[0];

  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "end" }); }, [active.all.length, activeId, typing]);

  const clientWrites = () => {
    if (typing) return;
    const next = main.later?.[view.nextIndex];
    if (!next) return;
    setActiveId(spec.mainId); setMobileThread(true);
    const delay = isMail ? 400 : 1600;
    if (!isMail) setTyping(true);
    setTimeout(() => { setTyping(false); setView((v) => ({ ...v, nextIndex: Math.min(v.nextIndex + 1, main.later?.length ?? 0) })); }, delay);
  };
  const startOver = () => {
    try { localStorage.removeItem(storeKey(spec.kind === "mail" ? "practice-mail" : "practice-chat")); localStorage.removeItem(viewKey(spec.kind)); } catch { /* ignore */ }
    setView({ nextIndex: 0, mine: [] }); setActiveId(spec.mainId); setDraft(""); setReplying(false); setTyping(false);
    void mountPanel(); // a fresh panel forgets the lock and the last result
  };
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setView((v) => ({ ...v, mine: [...v.mine, { threadId: active.id, text: text.slice(0, 2000), time: nowTime() }] }));
    setDraft(""); setReplying(false);
  };
  const more = (main.later?.length ?? 0) - view.nextIndex;

  const demoBar = (
    <div className="fixed bottom-4 left-4 z-30 flex max-w-[calc(100vw-9rem)] flex-wrap items-center gap-2 rounded-2xl border border-line bg-white/95 p-2 pl-3 shadow-lg backdrop-blur">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-faint">Demo controls</span>
      <button type="button" onClick={clientWrites} disabled={more <= 0 || typing}
        className="h-9 rounded-xl bg-ink px-3 text-sm font-medium text-white hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-50">
        {more <= 0 ? "No more messages" : "Client writes again"}
      </button>
      <button type="button" onClick={startOver} className="h-9 rounded-xl border border-line-strong bg-white px-3 text-sm font-medium text-ink hover:bg-bubble">Start over</button>
    </div>
  );

  const tip = tipOpen && (
    <div role="note" className="flex items-start gap-3 bg-ask-bg px-4 py-2.5 text-sm text-ask-fg">
      <p className="flex-1">
        <b>Try it:</b> press <b>Copy</b> under Asha&apos;s message, open <b>BriefReady</b> (bottom right), paste it and press <b>Check this message</b>, then <b>Lock as agreed scope</b>.
        Next press <b>Client writes again</b> (bottom left), copy her new message, paste it under &ldquo;When the client writes again&rdquo; and press <b>Check for changes</b>. Everything here is made up.
      </p>
      <button type="button" onClick={() => setTipOpen(false)} aria-label="Hide tip" className="rounded-lg px-2 text-lg leading-none hover:bg-black/5">×</button>
    </div>
  );

  const topBar = (
    <header className="flex h-14 items-center gap-3 border-b border-line bg-white px-3 sm:px-4">
      <a href="/extension" className="rounded-lg px-2 py-1 text-sm font-medium text-accent hover:bg-bubble" aria-label="Back to the extension page">←<span className="ml-1 hidden sm:inline">Back</span></a>
      <span className="flex items-center gap-2 text-[17px] font-semibold text-ink">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-white" aria-hidden="true">{isMail ? "✉" : "💬"}</span>
        {isMail ? "Mailbox" : "Chats"}
      </span>
      {isMail && <div className="ml-4 hidden max-w-xl flex-1 md:block"><input aria-label="Search mail" placeholder="Search mail" className="h-10 w-full rounded-full bg-bubble px-4 text-sm placeholder:text-faint focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent/30" /></div>}
      <div className="ml-auto flex items-center gap-2"><span className="hidden rounded-full bg-ask-bg px-2.5 py-1 text-[11px] font-semibold text-ask-fg sm:inline">Practice {isMail ? "mailbox" : "chat"}</span><AccountMenu user={user} /></div>
    </header>
  );

  // ------------------------------------------------------------------ mail
  if (isMail) {
    return (
      <div className={`flex h-screen flex-col bg-white transition-[padding] ${panelOpen ? "lg:pr-[392px]" : ""}`}>
        {topBar}{tip}
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Folders" className="hidden w-56 shrink-0 flex-col gap-1 border-r border-line p-3 lg:flex">
            <button type="button" className="mb-2 h-11 rounded-2xl bg-accent-soft px-5 text-left text-sm font-semibold text-accent">✎ Compose</button>
            {[["Inbox", String(threads.filter((t) => t.unread).length || "")], ["Starred", ""], ["Sent", ""], ["Drafts", ""], ["Spam", ""]].map(([n, c], i) => (
              <div key={n} className={`flex items-center justify-between rounded-full px-4 py-1.5 text-sm ${i === 0 ? "bg-bubble font-semibold text-ink" : "text-soft"}`}><span>{n}</span><span className="text-xs">{c}</span></div>
            ))}
          </nav>
          <section aria-label="Inbox" className={`${mobileThread ? "hidden" : "block"} w-full shrink-0 overflow-y-auto border-r border-line md:block md:w-80 lg:w-[22rem]`}>
            <ul className="divide-y divide-line">
              {threads.map((t) => {
                const last = t.all[t.all.length - 1];
                return (
                  <li key={t.id}>
                    <button type="button" onClick={() => { setActiveId(t.id); setMobileThread(true); setReplying(false); }}
                      className={`flex w-full gap-3 px-4 py-3 text-left hover:bg-bubble ${t.id === active.id ? "bg-accent-soft/40" : ""}`}>
                      <Avatar name={t.contact} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2"><span className={`truncate text-sm ${t.unread && t.id !== active.id ? "font-semibold text-ink" : "text-ink"}`}>{t.contact}</span><span className="shrink-0 text-xs text-faint">{last?.time ?? t.time}</span></span>
                        <span className="block truncate text-sm text-ink">{t.title}</span>
                        <span className="block truncate text-xs text-faint">{last?.text.replace(/\s+/g, " ")}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className={`${mobileThread ? "block" : "hidden"} min-w-0 flex-1 overflow-y-auto md:block`} aria-label="Conversation">
            <div className="border-b border-line px-5 py-3">
              <button type="button" onClick={() => setMobileThread(false)} className="mb-1 text-sm text-accent md:hidden">‹ Inbox</button>
              <h1 className="text-xl font-semibold text-ink">{active.title} <span className="ml-2 rounded bg-bubble px-1.5 py-0.5 align-middle text-xs font-normal text-soft">Inbox</span></h1>
            </div>
            <div data-demo-thread={`${spec.kind}-${active.id}`} className="divide-y divide-line pb-28">
              {active.all.map((m) => (
                <article key={m.id} data-demo-message="" data-from={m.from} data-name={m.name} className="flex gap-3 px-5 py-4">
                  <Avatar name={m.name} me={m.from === "me"} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><b className="text-ink">{m.from === "me" ? "You" : m.name}</b>
                      <span className="text-xs text-faint">{m.from === "me" ? "to " + active.contact : active.email ? `<${active.email}>` : ""}</span><span className="ml-auto text-xs text-faint">{m.time}</span></p>
                    <p data-demo-text="" className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-ink">{m.text}</p>
                    {m.from === "client" && <div className="mt-2"><CopyButton text={m.text} /></div>}
                  </div>
                </article>
              ))}
              <div ref={endRef} />
              <div className="px-5 py-4">
                {replying ? (
                  <div className="rounded-2xl border border-line-strong p-3">
                    <p className="mb-2 text-xs text-faint">To: {active.contact}</p>
                    <textarea aria-label="Write a reply" autoFocus rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000}
                      className="w-full resize-y rounded-lg bg-bubble p-2 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent/30" />
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={send} disabled={!draft.trim()} className="h-9 rounded-full bg-accent px-5 text-sm font-medium text-white disabled:opacity-50">Send</button>
                      <button type="button" onClick={() => { setReplying(false); setDraft(""); }} className="h-9 rounded-full px-4 text-sm text-soft hover:bg-bubble">Discard</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setReplying(true)} className="h-10 rounded-full border border-line-strong px-5 text-sm font-medium text-ink hover:bg-bubble">↩ Reply</button>
                    <button type="button" className="h-10 rounded-full border border-line-strong px-5 text-sm font-medium text-ink hover:bg-bubble">↪ Forward</button>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
        {demoBar}
      </div>
    );
  }

  // ------------------------------------------------------------------ chat
  return (
    <div className={`flex h-screen flex-col bg-white transition-[padding] ${panelOpen ? "lg:pr-[392px]" : ""}`}>
      {topBar}{tip}
      <div className="flex min-h-0 flex-1">
        <section aria-label="Chat list" className={`${mobileThread ? "hidden" : "flex"} w-full shrink-0 flex-col border-r border-line md:flex md:w-80`}>
          <div className="p-3"><input aria-label="Search chats" placeholder="Search or start a new chat" className="h-10 w-full rounded-full bg-bubble px-4 text-sm placeholder:text-faint focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent/30" /></div>
          <ul className="flex-1 overflow-y-auto">
            {threads.map((t) => {
              const last = t.all[t.all.length - 1];
              return (
                <li key={t.id}>
                  <button type="button" onClick={() => { setActiveId(t.id); setMobileThread(true); }}
                    className={`flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-bubble ${t.id === active.id ? "bg-accent-soft/40" : ""}`}>
                    <Avatar name={t.contact} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2"><span className="truncate text-[15px] font-medium text-ink">{t.contact}</span><span className="shrink-0 text-xs text-faint">{last?.time ?? t.time}</span></span>
                      <span className="block truncate text-sm text-soft">{last?.from === "me" ? "✓✓ " : ""}{last?.text.replace(/\s+/g, " ")}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        <section aria-label="Conversation" className={`${mobileThread ? "flex" : "hidden"} min-w-0 flex-1 flex-col bg-[#f3f1ec] md:flex`}>
          <div className="flex items-center gap-3 border-b border-line bg-white px-3 py-2.5">
            <button type="button" onClick={() => setMobileThread(false)} className="px-1 text-xl text-accent md:hidden" aria-label="Back to chats">‹</button>
            <Avatar name={active.contact} size={40} />
            <div><p className="text-[15px] font-semibold text-ink">{active.contact}</p><p className="text-xs text-faint">{typing && active.id === spec.mainId ? "typing…" : "online"}</p></div>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-6">
            <p className="mx-auto mb-3 w-fit rounded-lg bg-white px-3 py-1 text-xs text-soft shadow-sm">Today</p>
            <div data-demo-thread={`${spec.kind}-${active.id}`} className="space-y-1.5 pb-16">
              {active.all.map((m) => (
                <div key={m.id} data-demo-message="" data-from={m.from} data-name={m.name} className={`flex ${m.from === "me" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[82%] rounded-2xl px-3.5 py-2 shadow-sm sm:max-w-[65%] ${m.from === "me" ? "rounded-br-md bg-accent text-white" : "rounded-bl-md bg-white text-ink"}`}>
                    <p data-demo-text="" className="whitespace-pre-line text-[15px] leading-snug">{m.text}</p>
                    <p className={`mt-0.5 text-right text-[11px] ${m.from === "me" ? "text-white/75" : "text-faint"}`}>{m.time}{m.from === "me" ? " ✓✓" : ""}{m.from === "client" && <span className="ml-2"><CopyButton text={m.text} /></span>}</p>
                  </div>
                </div>
              ))}
              {typing && active.id === spec.mainId && (
                <div className="flex justify-start" aria-live="polite"><div className="rounded-2xl rounded-bl-md bg-white px-4 py-3 text-sm text-faint shadow-sm">{active.contact.replace(/\s*\(.*\)/, "")} is typing…</div></div>
              )}
              <div ref={endRef} />
            </div>
          </div>
          <form className="flex items-center gap-2 border-t border-line bg-white p-2.5" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input aria-label="Type a message" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} placeholder="Type a message"
              className="h-11 flex-1 rounded-full bg-bubble px-4 text-[15px] placeholder:text-faint focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent/30" />
            <button type="submit" disabled={!draft.trim()} aria-label="Send" className="flex h-11 w-11 items-center justify-center rounded-full bg-accent text-white disabled:opacity-50">➤</button>
          </form>
        </section>
      </div>
      {demoBar}
    </div>
  );
}
