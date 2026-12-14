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
  /** Mail only: starts in the Spam folder. */
  folder?: "spam";
}
export interface PracticeSpec { kind: "mail" | "chat"; threads: Thread[]; mainId: string }

const storeKey = (k: string) => `briefready.practice.${k}`;
const panelStore: PanelStore = {
  async get(key) { try { const v = localStorage.getItem(storeKey(key)); return v ? (JSON.parse(v) as ThreadState) : null; } catch { return null; } },
  async set(key, state) { try { localStorage.setItem(storeKey(key), JSON.stringify(state)); } catch { /* storage blocked */ } },
};

interface Out { id: string; to: string; subject: string; text: string; time: string }
interface Draft { id: string; to: string; subject: string; text: string }
type Folder = "inbox" | "starred" | "sent" | "drafts" | "spam";
interface ViewState {
  nextIndex: number; mine: { threadId: string; text: string; time: string }[];
  /** Mail: conversations the user starred, moved to spam, or took back out of spam; mails composed; saved drafts. */
  starred: string[]; spam: string[]; notSpam: string[]; sent: Out[]; drafts: Draft[];
}
const viewKey = (kind: string) => `briefready.practice.view.${kind}`;
const freshView = (): ViewState => ({ nextIndex: 0, mine: [], starred: [], spam: [], notSpam: [], sent: [], drafts: [] });
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
function loadView(kind: string): ViewState {
  try {
    const v = JSON.parse(localStorage.getItem(viewKey(kind)) ?? "null") as Partial<ViewState> | null;
    if (v && typeof v.nextIndex === "number" && Array.isArray(v.mine)) {
      const rows = <T,>(x: unknown, ok: (r: Record<string, unknown>) => boolean): T[] => (Array.isArray(x) ? (x.filter((r) => typeof r === "object" && r !== null && ok(r as Record<string, unknown>)) as T[]) : []);
      const mail = (r: Record<string, unknown>) => typeof r.id === "string" && typeof r.to === "string" && typeof r.subject === "string" && typeof r.text === "string";
      return { nextIndex: v.nextIndex, mine: v.mine, starred: strings(v.starred), spam: strings(v.spam), notSpam: strings(v.notSpam), sent: rows<Out>(v.sent, mail), drafts: rows<Draft>(v.drafts, mail) };
    }
  } catch { /* ignore */ }
  return freshView();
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

function Empty({ text }: { text: string }) {
  return <p className="px-5 py-10 text-center text-sm text-faint">{text}</p>;
}

function Avatar({ name, size = 36, me = false }: { name: string; size?: number; me?: boolean }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-full text-xs font-semibold ${me ? "bg-ink text-white" : colorFor(name)}`}>{initials(name)}</span>
  );
}

export default function PracticePage({ spec, user }: { spec: PracticeSpec; user: AccountUser }) {
  const [view, setView] = useState<ViewState>(freshView);
  const [ready, setReady] = useState(false);
  const [activeId, setActiveId] = useState(spec.mainId);
  const [mobileThread, setMobileThread] = useState(true); // on small screens: list or conversation
  const [tipOpen, setTipOpen] = useState(true);
  const [typing, setTyping] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [replying, setReplying] = useState(false);
  const [folder, setFolder] = useState<Folder>("inbox");
  const [openSent, setOpenSent] = useState<string | null>(null);
  const [composing, setComposing] = useState<Draft | null>(null);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<string | null>(null);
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
    setView(freshView()); setActiveId(spec.mainId); setDraft(""); setReplying(false); setTyping(false);
    setFolder("inbox"); setOpenSent(null); setComposing(null); setQuery(""); setMobileThread(true);
    void mountPanel(); // a fresh panel forgets the lock and the last result
  };
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setView((v) => ({ ...v, mine: [...v.mine, { threadId: active.id, text: text.slice(0, 2000), time: nowTime() }] }));
    setDraft(""); setReplying(false);
  };
  const more = (main.later?.length ?? 0) - view.nextIndex;

  // ---- mail folders (Inbox, Starred, Sent, Drafts, Spam), compose, star and spam
  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast((t) => (t === msg ? null : t)), 2600); };
  const inSpam = (t: { id: string; folder?: "spam" }) => (t.folder === "spam" ? !view.notSpam.includes(t.id) : view.spam.includes(t.id));
  const lastText = (t: { all: Msg[] }) => t.all[t.all.length - 1]?.text.replace(/\s+/g, " ") ?? "";
  const q = query.trim().toLowerCase();
  const hit = (...parts: string[]) => !q || parts.some((p) => p.toLowerCase().includes(q));
  const folderThreads = threads.filter((t) => (folder === "inbox" ? !inSpam(t) : folder === "spam" ? inSpam(t) : folder === "starred" ? view.starred.includes(t.id) : false))
    .filter((t) => hit(t.title, t.contact, lastText(t)));
  const sentItems: Out[] = [
    ...view.sent,
    ...threads.flatMap((t) => t.all.filter((m) => m.from === "me").reverse().map((m): Out => ({ id: `${t.id}-${m.id}`, to: t.contact, subject: "Re: " + t.title, text: m.text, time: m.time }))),
  ].filter((m) => hit(m.to, m.subject, m.text));
  const draftItems = view.drafts.filter((d) => hit(d.to, d.subject, d.text));
  const activeInFolder = folderThreads.some((t) => t.id === active.id);
  const openedSent = folder === "sent" ? sentItems.find((m) => m.id === openSent) ?? null : null;
  const unreadCount = threads.filter((t) => t.unread && !inSpam(t)).length;
  const starred = view.starred.includes(active.id);
  const toggleStar = () => setView((v) => ({ ...v, starred: v.starred.includes(active.id) ? v.starred.filter((x) => x !== active.id) : [...v.starred, active.id] }));
  const toggleSpam = () => {
    const wasSpam = inSpam(active);
    setView((v) => (wasSpam
      ? { ...v, spam: v.spam.filter((x) => x !== active.id), notSpam: active.folder === "spam" ? [...v.notSpam, active.id] : v.notSpam }
      : { ...v, spam: [...v.spam, active.id], notSpam: v.notSpam.filter((x) => x !== active.id) }));
    flash(wasSpam ? "Moved back to Inbox" : "Reported as spam and moved to Spam");
    setMobileThread(false);
  };
  const goFolder = (f: Folder) => { setFolder(f); setOpenSent(null); setQuery(""); setReplying(false); setMobileThread(false); if (f === "inbox") setActiveId((id) => (threads.find((t) => t.id === id && !inSpam(t)) ? id : spec.mainId)); };
  const openCompose = (d?: Partial<Draft>) => { setComposeError(null); setComposing({ id: d?.id ?? `d-${Date.now()}`, to: d?.to ?? "", subject: d?.subject ?? "", text: d?.text ?? "" }); };
  const saveDraftIfAny = (d: Draft) => {
    const has = d.to.trim() || d.subject.trim() || d.text.trim();
    setView((v) => ({ ...v, drafts: [d, ...v.drafts.filter((x) => x.id !== d.id)].filter((x) => has || x.id !== d.id).slice(0, 20) }));
    if (has) flash("Draft saved");
  };
  const closeCompose = () => { if (composing) saveDraftIfAny(composing); setComposing(null); };
  const discardCompose = () => { if (composing) setView((v) => ({ ...v, drafts: v.drafts.filter((x) => x.id !== composing.id) })); setComposing(null); };
  const sendCompose = () => {
    if (!composing) return;
    const to = composing.to.trim();
    if (!to) { setComposeError("Add who it is to."); return; }
    if (!composing.subject.trim() && !composing.text.trim()) { setComposeError("Write a subject or a message first."); return; }
    const out: Out = { id: `s-${Date.now()}`, to, subject: composing.subject.trim() || "(no subject)", text: composing.text.trim().slice(0, 2000), time: nowTime() };
    setView((v) => ({ ...v, sent: [out, ...v.sent].slice(0, 30), drafts: v.drafts.filter((x) => x.id !== composing.id) }));
    setComposing(null); flash("Message sent. (This is a demo, so nothing leaves this page.)");
  };
  const forward = () => openCompose({ subject: "Fwd: " + active.title, text: `\n\n---------- Forwarded message ----------\n${active.all[active.all.length - 1]?.text ?? ""}` });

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
      {isMail && <div className="ml-4 hidden max-w-xl flex-1 md:block"><input aria-label="Search mail" placeholder="Search mail" value={query} onChange={(e) => setQuery(e.target.value)} className="h-10 w-full rounded-full bg-bubble px-4 text-sm placeholder:text-faint focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent/30" /></div>}
      <div className="ml-auto flex items-center gap-2"><span className="hidden rounded-full bg-ask-bg px-2.5 py-1 text-[11px] font-semibold text-ask-fg sm:inline">Practice {isMail ? "mailbox" : "chat"}</span><AccountMenu user={user} /></div>
    </header>
  );

  // ------------------------------------------------------------------ mail
  if (isMail) {
    const folders: [Folder, string, string][] = [
      ["inbox", "Inbox", unreadCount ? String(unreadCount) : ""], ["starred", "Starred", view.starred.length ? String(view.starred.length) : ""],
      ["sent", "Sent", ""], ["drafts", "Drafts", view.drafts.length ? String(view.drafts.length) : ""], ["spam", "Spam", ""],
    ];
    const folderName = folders.find(([f]) => f === folder)![1];
    return (
      <div className={`flex h-screen flex-col bg-white transition-[padding] ${panelOpen ? "lg:pr-[392px]" : ""}`}>
        {topBar}{tip}
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Folders" className="hidden w-56 shrink-0 flex-col gap-1 border-r border-line p-3 lg:flex">
            <button type="button" onClick={() => openCompose()} className="mb-2 h-11 rounded-2xl bg-accent-soft px-5 text-left text-sm font-semibold text-accent hover:brightness-95">✎ Compose</button>
            {folders.map(([f, n, c]) => (
              <button key={f} type="button" onClick={() => goFolder(f)} aria-current={folder === f ? "page" : undefined}
                className={`flex items-center justify-between rounded-full px-4 py-1.5 text-left text-sm hover:bg-bubble ${folder === f ? "bg-bubble font-semibold text-ink" : "text-soft"}`}><span>{n}</span><span className="text-xs">{c}</span></button>
            ))}
          </nav>
          <section aria-label={folderName} className={`${mobileThread ? "hidden" : "block"} w-full shrink-0 overflow-y-auto border-r border-line md:block md:w-80 lg:w-[22rem]`}>
            <div className="flex items-center gap-2 border-b border-line p-2 lg:hidden">
              <button type="button" onClick={() => openCompose()} className="h-9 shrink-0 rounded-full bg-accent-soft px-4 text-sm font-semibold text-accent">✎ Compose</button>
              <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Folders">
                {folders.map(([f, n]) => (
                  <button key={f} type="button" role="tab" aria-selected={folder === f} onClick={() => goFolder(f)}
                    className={`h-9 shrink-0 rounded-full px-3 text-sm ${folder === f ? "bg-bubble font-semibold text-ink" : "text-soft"}`}>{n}</button>
                ))}
              </div>
            </div>
            <div className="border-b border-line p-2 md:hidden"><input aria-label="Search mail" placeholder="Search mail" value={query} onChange={(e) => setQuery(e.target.value)} className="h-10 w-full rounded-full bg-bubble px-4 text-sm placeholder:text-faint focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent/30" /></div>
            <p className="border-b border-line px-4 py-2 text-xs font-semibold uppercase tracking-wide text-faint">{folderName}</p>
            {folder === "sent" && (
              sentItems.length === 0 ? <Empty text={q ? "No sent mail matches your search." : "Nothing sent yet. Use Compose to write a message."} /> : (
                <ul className="divide-y divide-line">
                  {sentItems.map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => { setOpenSent(m.id); setMobileThread(true); }} className={`flex w-full gap-3 px-4 py-3 text-left hover:bg-bubble ${openSent === m.id ? "bg-accent-soft/40" : ""}`}>
                        <Avatar name={m.to} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2"><span className="truncate text-sm text-ink">To: {m.to}</span><span className="shrink-0 text-xs text-faint">{m.time}</span></span>
                          <span className="block truncate text-sm text-ink">{m.subject}</span>
                          <span className="block truncate text-xs text-faint">{m.text.replace(/\s+/g, " ")}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            )}
            {folder === "drafts" && (
              draftItems.length === 0 ? <Empty text={q ? "No drafts match your search." : "No drafts. A message you close without sending is saved here."} /> : (
                <ul className="divide-y divide-line">
                  {draftItems.map((d) => (
                    <li key={d.id}>
                      <button type="button" onClick={() => openCompose(d)} className="flex w-full gap-3 px-4 py-3 text-left hover:bg-bubble">
                        <Avatar name={d.to || "Draft"} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-ink"><span className="text-rose-700">Draft</span> · {d.to || "(no recipient)"}</span>
                          <span className="block truncate text-sm text-ink">{d.subject || "(no subject)"}</span>
                          <span className="block truncate text-xs text-faint">{d.text.replace(/\s+/g, " ")}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            )}
            {(folder === "inbox" || folder === "starred" || folder === "spam") && (
              folderThreads.length === 0 ? (
                <Empty text={q ? "No conversations match your search." : folder === "starred" ? "No starred conversations. Open one and press the star." : folder === "spam" ? "No spam. Nice." : "Your inbox is empty."} />
              ) : (
                <ul className="divide-y divide-line">
                  {folderThreads.map((t) => {
                    const last = t.all[t.all.length - 1];
                    return (
                      <li key={t.id}>
                        <button type="button" onClick={() => { setActiveId(t.id); setMobileThread(true); setReplying(false); }}
                          className={`flex w-full gap-3 px-4 py-3 text-left hover:bg-bubble ${t.id === active.id ? "bg-accent-soft/40" : ""}`}>
                          <Avatar name={t.contact} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2"><span className={`truncate text-sm ${t.unread && t.id !== active.id ? "font-semibold text-ink" : "text-ink"}`}>{view.starred.includes(t.id) && <span className="mr-1 text-amber-500" aria-label="Starred">★</span>}{t.contact}</span><span className="shrink-0 text-xs text-faint">{last?.time ?? t.time}</span></span>
                            <span className="block truncate text-sm text-ink">{t.title}</span>
                            <span className="block truncate text-xs text-faint">{last?.text.replace(/\s+/g, " ")}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )
            )}
          </section>
          <section className={`${mobileThread ? "block" : "hidden"} min-w-0 flex-1 overflow-y-auto md:block`} aria-label="Conversation">
            {openedSent ? (
              <div className="pb-28">
                <div className="border-b border-line px-5 py-3">
                  <button type="button" onClick={() => setMobileThread(false)} className="mb-1 text-sm text-accent md:hidden">‹ Sent</button>
                  <h1 className="text-xl font-semibold text-ink">{openedSent.subject} <span className="ml-2 rounded bg-bubble px-1.5 py-0.5 align-middle text-xs font-normal text-soft">Sent</span></h1>
                </div>
                <article className="flex gap-3 px-5 py-4">
                  <Avatar name="You" me />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><b className="text-ink">You</b><span className="text-xs text-faint">to {openedSent.to}</span><span className="ml-auto text-xs text-faint">{openedSent.time}</span></p>
                    <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-ink">{openedSent.text || "(no message)"}</p>
                  </div>
                </article>
              </div>
            ) : folder === "sent" || folder === "drafts" || !activeInFolder ? (
              <div className="hidden h-full items-center justify-center p-8 text-center text-sm text-faint md:flex">{folder === "drafts" ? "Pick a draft to keep writing." : "Pick a conversation to read it."}</div>
            ) : (<>
            <div className="border-b border-line px-5 py-3">
              <button type="button" onClick={() => setMobileThread(false)} className="mb-1 text-sm text-accent md:hidden">‹ {folderName}</button>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold text-ink">{active.title} <span className="ml-2 rounded bg-bubble px-1.5 py-0.5 align-middle text-xs font-normal text-soft">{inSpam(active) ? "Spam" : "Inbox"}</span></h1>
                <span className="ml-auto flex gap-1">
                  <button type="button" onClick={toggleStar} aria-pressed={starred} aria-label={starred ? "Remove star" : "Star this conversation"} className={`h-9 rounded-full px-3 text-sm hover:bg-bubble ${starred ? "text-amber-500" : "text-soft"}`}>{starred ? "★ Starred" : "☆ Star"}</button>
                  <button type="button" onClick={toggleSpam} className="h-9 rounded-full px-3 text-sm text-soft hover:bg-bubble">{inSpam(active) ? "Not spam" : "Report spam"}</button>
                </span>
              </div>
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
                    <button type="button" onClick={forward} className="h-10 rounded-full border border-line-strong px-5 text-sm font-medium text-ink hover:bg-bubble">↪ Forward</button>
                  </div>
                )}
              </div>
            </div>
            </>)}
          </section>
        </div>
        {composing && (
          <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/30 sm:items-center" role="dialog" aria-modal="true" aria-label="New message">
            <form onSubmit={(e) => { e.preventDefault(); sendCompose(); }} className="flex max-h-[92vh] w-full max-w-xl flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
              <div className="flex items-center justify-between rounded-t-2xl bg-ink px-4 py-2.5 text-sm font-medium text-white">
                <span>New message</span>
                <button type="button" onClick={closeCompose} aria-label="Close and save draft" className="rounded px-2 text-lg leading-none hover:bg-white/15">×</button>
              </div>
              <div className="space-y-2 overflow-y-auto p-4">
                <input aria-label="To" placeholder="To" autoFocus value={composing.to} onChange={(e) => setComposing({ ...composing, to: e.target.value })} maxLength={200} className="h-10 w-full border-b border-line px-1 text-sm focus:outline-none focus:border-accent" />
                <input aria-label="Subject" placeholder="Subject" value={composing.subject} onChange={(e) => setComposing({ ...composing, subject: e.target.value })} maxLength={200} className="h-10 w-full border-b border-line px-1 text-sm focus:outline-none focus:border-accent" />
                <textarea aria-label="Message" placeholder="Write your message" rows={8} value={composing.text} onChange={(e) => setComposing({ ...composing, text: e.target.value })} maxLength={2000} className="w-full resize-y rounded-lg bg-bubble p-2 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent/30" />
                {composeError && <p role="alert" className="text-sm text-must">{composeError}</p>}
              </div>
              <div className="flex items-center gap-2 border-t border-line p-3">
                <button type="submit" className="h-10 rounded-full bg-accent px-6 text-sm font-medium text-white hover:brightness-95">Send</button>
                <button type="button" onClick={discardCompose} className="h-10 rounded-full px-4 text-sm text-soft hover:bg-bubble">Discard</button>
              </div>
            </form>
          </div>
        )}
        {toast && <div role="status" className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-white shadow-lg">{toast}</div>}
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
          <div className="p-3"><input aria-label="Search chats" placeholder="Search or start a new chat" value={query} onChange={(e) => setQuery(e.target.value)} className="h-10 w-full rounded-full bg-bubble px-4 text-sm placeholder:text-faint focus:bg-white focus:outline-none focus:ring-2 focus:ring-accent/30" /></div>
          <ul className="flex-1 overflow-y-auto">
            {threads.filter((t) => hit(t.contact, lastText(t))).map((t) => {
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
