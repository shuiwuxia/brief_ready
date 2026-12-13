// The BriefReady side panel. One implementation, used by the Chrome extension (on Gmail and WhatsApp Web)
// and by the practice pages inside the app. It lives in a Shadow DOM so the host page's styles cannot touch it.
// The panel never reads the host page. The person copies the client's message and pastes it in, so it works the same
// everywhere and cannot break when Gmail or WhatsApp change their layout.
import { lockFromAudit } from "../scope/lock";
import type { ScopeCheckResult, ScopeFlag } from "../scope/types";
import type { PanelApi, PanelStore, Site, ThreadState } from "./types";

export const MAX_CHARS = 20_000;

export interface PanelOptions {
  site: Site;
  api: PanelApi;
  store: PanelStore;
  /** Where "Open BriefReady" goes. */
  appUrl: string;
  doc?: Document;
  startOpen?: boolean;
  /** Called when the panel opens or closes (the practice pages use it to make room for the panel). */
  onOpenChange?: (open: boolean) => void;
}
export interface PanelHandle { open(): void; close(): void; toggle(): void; refresh(): void; destroy(): void }

type OkAudit = Extract<Awaited<ReturnType<PanelApi["audit"]>>, { ok: true }>;

const KIND_LABEL: Record<ScopeFlag["kind"], string> = {
  addition: "Something extra", "deadline-change": "Date changed", "budget-change": "Budget changed", contradiction: "Conflicts with what was agreed",
};

const CSS = `
:host{all:initial}
*{box-sizing:border-box;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.launcher{position:fixed;right:18px;bottom:18px;z-index:2147483646;display:inline-flex;align-items:center;gap:8px;border:0;border-radius:999px;background:#1f2430;color:#fff;padding:11px 16px;font-size:14px;font-weight:600;cursor:pointer;box-shadow:0 6px 20px rgba(31,36,48,.28)}
.launcher:focus-visible,.btn:focus-visible,.tab:focus-visible,.x:focus-visible{outline:2px solid #4f46e5;outline-offset:2px}
.dot{width:9px;height:9px;border-radius:50%;background:#f59e0b;display:none}
.launcher.alert .dot{display:inline-block}
.panel{position:fixed;right:18px;bottom:70px;z-index:2147483647;width:372px;max-width:calc(100vw - 24px);max-height:calc(100vh - 92px);display:none;flex-direction:column;background:#fbf9f5;color:#1f2430;border:1px solid #e4ddd1;border-radius:20px;box-shadow:0 14px 44px rgba(31,36,48,.25);font-size:13.5px;line-height:1.45}
.panel.open{display:flex}
.head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #e4ddd1}
.head b{font-size:15px}.head small{color:#6b7280;flex:1}
.x{border:0;background:transparent;font-size:20px;line-height:1;cursor:pointer;color:#6b7280;border-radius:8px;padding:2px 8px}
.body{padding:14px;overflow-y:auto;display:flex;flex-direction:column;gap:12px}
.card{background:#fff;border:1px solid #e4ddd1;border-radius:14px;padding:12px}
.card h3{margin:0 0 4px;font-size:13.5px}
.muted{color:#6b7280;font-size:12.5px}
.btn{border:1px solid #cfc7b8;background:#fff;color:#1f2430;border-radius:10px;padding:8px 12px;font-size:13px;font-weight:600;cursor:pointer}
.btn:hover{background:#f3eee6}.btn[disabled]{opacity:.5;cursor:not-allowed}
.btn.primary{background:#4f46e5;border-color:#4f46e5;color:#fff}.btn.primary:hover{background:#4338ca}
.btn.danger{color:#b42318}
.row{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.score{display:flex;align-items:center;gap:12px}
.ring{width:48px;height:48px;border-radius:50%;border:5px solid #e4ddd1;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px}
.ring.ok{border-color:#16a34a}.ring.mid{border-color:#f59e0b}.ring.low{border-color:#e11d48}
ul{margin:6px 0 0;padding-left:18px}li{margin:3px 0}
.note{background:#fff4d6;border-radius:10px;padding:8px 10px;color:#7a4b00;font-size:12.5px}
.err{background:#fde8e8;border-radius:10px;padding:8px 10px;color:#9b1c1c;font-size:12.5px}
.ok{color:#15803d}
textarea{width:100%;min-height:84px;resize:vertical;border:1px solid #cfc7b8;border-radius:10px;padding:8px;font-size:13px;color:#1f2430;background:#fff}
textarea:focus{outline:2px solid #4f46e5;border-color:#4f46e5}
.quote{background:#f3eee6;border-radius:10px;padding:7px 9px;font-style:italic}
.tag{display:inline-block;border-radius:999px;padding:1px 8px;font-size:11.5px;font-weight:600;background:#fde8e8;color:#9b1c1c}
.tag.amber{background:#fff4d6;color:#7a4b00}
.seg{display:flex;gap:6px;margin:8px 0}.tab{flex:1;border:1px solid #cfc7b8;background:#fff;border-radius:10px;padding:7px;font-size:12.5px;cursor:pointer;text-align:left}
.tab[aria-checked=true]{border-color:#4f46e5;background:#eef0ff}
.spin{display:inline-block;width:12px;height:12px;border:2px solid #cfc7b8;border-top-color:#4f46e5;border-radius:50%;animation:s .8s linear infinite;vertical-align:-2px;margin-right:6px}
@keyframes s{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
`;

let D: Document = undefined as unknown as Document; // set by mountPanel; elements are created in the page's own document
type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = D.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false || v === null) continue;
    if (k === "class") e.className = String(v);
    else if (k === "text") e.textContent = String(v);
    else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v as EventListener);
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids) if (kid !== null && kid !== undefined && kid !== false) e.append(kid);
  return e;
}

const clip = (s: string, n: number) => { const f = s.replace(/\s+/g, " ").trim(); return f.length > n ? f.slice(0, n - 1) + "…" : f; };
const when = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

async function copy(doc: Document, text: string): Promise<boolean> {
  try { await doc.defaultView?.navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try {
    const t = doc.createElement("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0"; doc.body.append(t); t.select();
    const ok = doc.execCommand("copy"); t.remove(); return ok;
  } catch { return false; }
}

export function mountPanel(opts: PanelOptions): PanelHandle {
  const doc = opts.doc ?? document;
  D = doc;
  const { site, api, store } = opts;
  const key = site.id;

  let isOpen = opts.startOpen === true;
  let reportedOpen: boolean | null = null;
  let state: ThreadState = { checks: [] };
  let working: "audit" | "scope" | null = null;
  let audit: OkAudit | null = null;
  let error: string | null = null;
  let flash: string | null = null;
  let paste = "";
  let newMsg = "";
  let replyChoice: "extra" | "included" = "extra";
  let replyText = "";
  let replyFor: ScopeCheckResult | null = null;
  let confirmUnlock = false;
  let destroyed = false;
  let scrollTo: "scope" | "result" | null = null;

  const host = doc.createElement("div");
  host.setAttribute("data-briefready-panel", "");
  const root = host.attachShadow({ mode: "open" });
  root.append(h("style", { text: CSS }));
  const launcher = h("button", { class: "launcher", type: "button", "aria-haspopup": "dialog", onclick: () => toggle() }, h("span", { class: "dot", "aria-hidden": "true" }), "BriefReady");
  const panel = h("div", { class: "panel", role: "dialog", "aria-label": "BriefReady" });
  root.append(launcher, panel);
  doc.body.append(host);

  const loadState = async () => {
    state = (await store.get(key).catch(() => null)) ?? { checks: [] };
    if (destroyed) return;
    render();
  };
  const save = async () => { await store.set(key, state).catch(() => { /* storage full or blocked: the panel still works */ }); };

  // ---- actions --------------------------------------------------------------
  async function checkConversation() {
    if (working) return;
    const text = paste.trim();
    if (text === "") { error = "Paste the client's message first."; render(); return; }
    if (text.length > MAX_CHARS) { error = "This is too long. Paste only the client's part."; render(); return; }
    working = "audit"; error = null; flash = null; render();
    const res = await api.audit(text).catch(() => null);
    working = null;
    if (destroyed) return;
    if (!res) error = "We couldn't reach BriefReady. Check your connection and try again.";
    else if (!res.ok) error = res.error;
    else { audit = res; scrollTo = "scope"; }
    render();
  }

  async function lockScope() {
    if (!audit) return;
    const made = lockFromAudit(audit.audit, audit.preScan);
    if (!made.ok) { error = made.error; render(); return; }
    state = { lock: made.lock, checks: [] };
    replyFor = null; error = null; newMsg = ""; flash = `Scope locked: ${made.lock.points.length} agreed ${made.lock.points.length === 1 ? "point" : "points"}.`;
    await save(); render();
  }

  async function unlock() {
    if (!confirmUnlock) { confirmUnlock = true; render(); return; }
    confirmUnlock = false; state = { checks: [] }; replyFor = null; newMsg = ""; flash = "Scope unlocked."; await save(); render();
  }

  async function startOver() {
    if (working) return;
    paste = ""; newMsg = ""; audit = null; error = null; replyFor = null; confirmUnlock = false; state = { checks: [] };
    await save(); render();
  }

  async function checkNewest() {
    const message = newMsg.trim();
    if (!state.lock || working) return;
    if (message === "") { error = "Paste the client's new message first."; render(); return; }
    if (message.length > MAX_CHARS) { error = "This is too long. Paste only the new message."; render(); return; }
    working = "scope"; error = null; flash = null; render();
    const res = await api.scopeCheck(state.lock, message).catch(() => null);
    working = null;
    if (destroyed) return;
    if (!res) error = "We couldn't reach BriefReady. Check your connection and try again.";
    else if (!res.ok) error = res.error;
    else {
      const result: ScopeCheckResult = { mode: res.mode, notice: res.notice, flags: res.flags, dropped: res.dropped, replies: res.replies };
      state = { ...state, checks: [{ at: Date.now(), message, result }, ...state.checks.filter((c) => c.message !== message)].slice(0, 5) };
      replyFor = null; scrollTo = "scope"; await save();
    }
    render();
  }

  // ---- drawing --------------------------------------------------------------
  function textBox(label: string, placeholder: string, value: string, onInput: (v: string) => void): HTMLTextAreaElement {
    const ta = h("textarea", { "aria-label": label, placeholder, maxlength: String(MAX_CHARS) });
    ta.value = value;
    ta.addEventListener("input", () => { onInput(ta.value); });
    return ta;
  }

  function conversationCard(): HTMLElement {
    const card = h("div", { class: "card" }, h("h3", { text: "The client's message" }),
      h("p", { class: "muted", text: `In ${site.label}, select what the client wrote, copy it, and paste it here. BriefReady never reads the page by itself.` }));
    const btn = h("button", { class: "btn primary", type: "button", disabled: working !== null, onclick: () => void checkConversation() },
      working === "audit" ? h("span", { class: "spin" }) : null, working === "audit" ? "Checking…" : audit ? "Check again" : "Check this message");
    card.append(h("div", { style: "margin-top:8px" }, textBox("Paste the client's message", "Paste the client's message here…", paste, (v) => { paste = v; })));
    const row = h("div", { class: "row" }, btn);
    if (paste !== "" || audit || state.lock) row.append(h("button", { class: "btn", type: "button", disabled: working !== null, onclick: () => void startOver() }, "Start over"));
    card.append(row);
    return card;
  }

  function resultCard(a: OkAudit): HTMLElement {
    const r = a.audit.readiness; const qs = a.audit.questions;
    const tone = r.score >= 75 ? "ok" : r.score >= 40 ? "mid" : "low";
    const card = h("div", { class: "card" },
      h("div", { class: "score" }, h("div", { class: `ring ${tone}`, text: String(r.score), "aria-hidden": "true" }),
        h("div", {}, h("b", { text: r.label === "Ready" ? "Ready to quote" : r.label === "Almost ready" ? "Almost ready to quote" : r.label === "Blocked" ? "Blocked" : "Not ready to quote" }),
          h("div", { class: "muted", text: qs.length === 0 ? "Everything important is confirmed." : `${qs.length} ${qs.length === 1 ? "thing" : "things"} to ask before quoting.` }))));
    if (a.mode === "degraded") card.append(h("p", { class: "note", style: "margin-top:8px", text: `${a.notice ?? "The AI wasn't available."} This used our built-in scanner only.` }));
    if (qs.length > 0) {
      card.append(h("h3", { style: "margin-top:10px", text: "Questions to send" }), h("ul", {}, ...qs.slice(0, 3).map((q) => h("li", { text: q.text }))));
      if (qs.length > 3) card.append(h("p", { class: "muted", text: `and ${qs.length - 3} more. "Copy questions" copies all ${qs.length}.` }));
    }
    const row = h("div", { class: "row" });
    if (qs.length > 0) row.append(h("button", { class: "btn", type: "button", onclick: async () => { flash = (await copy(doc, qs.map((q) => `- ${q.text}`).join("\n"))) ? "Questions copied." : "Couldn't copy. Select the text and copy it yourself."; render(); } }, "Copy questions"));
    row.append(h("button", { class: "btn", type: "button", onclick: async () => { flash = (await copy(doc, a.audit.brief.markdown)) ? "Brief copied." : "Couldn't copy. Open BriefReady to copy it."; render(); } }, "Copy brief"));
    row.append(h("a", { class: "btn", href: opts.appUrl, target: "_blank", rel: "noopener noreferrer", style: "text-decoration:none;display:inline-block" }, "Open BriefReady"));
    card.append(row);
    return card;
  }

  function flagItem(f: ScopeFlag): HTMLElement {
    return h("li", { style: "list-style:none;margin:8px 0 0 -18px" },
      h("span", { class: f.kind === "addition" ? "tag amber" : "tag", text: KIND_LABEL[f.kind] }), " ", h("b", { text: f.summary }),
      h("div", { class: "quote", style: "margin-top:5px", text: `“${clip(f.quote, 220)}”` }),
      h("div", { class: "muted", text: `Found in the client's message · ${f.source === "ai" ? "spotted by the AI, confirmed by our code" : "found by our built-in rules"}` }),
      f.from ? h("div", { class: "muted", text: `Agreed: ${f.from} → ${f.to ? `Now: ${f.to}` : "the message gives no figure"}` }) : null,
      f.refersToText ? h("div", { class: "muted", text: `Agreed point: ${f.refersToText}` }) : null);
  }

  function scopeCard(): HTMLElement | null {
    if (!state.lock) {
      if (!audit) return null;
      const confirmed = audit.audit.items.filter((i) => i.status === "confirmed").length;
      return h("div", { class: "card", "data-scope": "" }, h("h3", { text: "Protect what you agreed" }),
        h("p", { class: "muted", text: "Once you and your client agree what is included, lock it. When they write again, BriefReady shows if the new message adds work, moves the date or changes the budget." }),
        h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", disabled: confirmed === 0, onclick: () => void lockScope() }, "Lock as agreed scope")),
        confirmed === 0 ? h("p", { class: "muted", text: "Nothing is confirmed yet, so there is nothing to lock." }) : null);
    }
    const lock = state.lock; const latest = state.checks[0];
    const card = h("div", { class: "card", "data-scope": "" },
      h("h3", { text: `Agreed scope locked on ${when(lock.lockedAt)}` }),
      h("p", { class: "muted", text: `${lock.points.length} agreed ${lock.points.length === 1 ? "point" : "points"}${lock.deadline ? ` · date ${lock.deadline.text}` : ""}${lock.budget ? ` · budget ${lock.budget.text}` : ""}` }),
      h("h3", { style: "margin-top:10px", text: "When the client writes again" }),
      h("p", { class: "muted", text: "Paste their new message to see if it adds work, moves the date or changes the budget." }),
      textBox("Paste the client's new message", "Paste the client's new message here…", newMsg, (v) => { newMsg = v; }));
    const check = h("button", { class: "btn primary", type: "button", disabled: working !== null, onclick: () => void checkNewest() },
      working === "scope" ? h("span", { class: "spin" }) : null, working === "scope" ? "Checking…" : "Check for changes");
    card.append(h("div", { class: "row" }, check, h("button", { class: "btn danger", type: "button", disabled: working !== null, onclick: () => void unlock() }, confirmUnlock ? "Sure? Click again to unlock" : "Unlock")));

    if (latest) {
      card.append(h("div", { class: "quote", style: "margin-top:10px", text: `Last message checked: “${clip(latest.message, 160)}”` }));
      const res = latest.result; const n = res.flags.length;
      card.append(h("h3", { style: "margin-top:12px", class: n ? "" : "ok", text: n === 0 ? "Nothing goes beyond what was agreed" : `${n} ${n === 1 ? "thing goes" : "things go"} beyond what was agreed` }));
      if (res.mode === "degraded") card.append(h("p", { class: "note", text: `${res.notice ?? "The AI wasn't available."} We checked dates, amounts and common "can you also…" wording only, so subtler changes may be missed.` }));
      if (n > 0) card.append(h("ul", {}, ...res.flags.map(flagItem)));
      if (res.dropped > 0) card.append(h("p", { class: "muted", text: `${res.dropped} ${res.dropped === 1 ? "suggestion" : "suggestions"} from the AI ${res.dropped === 1 ? "was" : "were"} discarded because there was no proof in the message.` }));
      if (res.replies) {
        if (replyFor !== res) { replyFor = res; replyText = res.replies[replyChoice]; }
        const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "How do you want to answer?" },
          ...([["extra", "This needs more time or budget"], ["included", "This is included"]] as const).map(([id, label]) =>
            h("button", { class: "tab", type: "button", role: "radio", "aria-checked": String(replyChoice === id), onclick: () => { replyChoice = id; replyText = res.replies![id]; render(); } }, label)));
        const ta = h("textarea", { "aria-label": "Reply text", rows: "8" }); ta.value = replyText; ta.addEventListener("input", () => { replyText = ta.value; });
        card.append(h("h3", { style: "margin-top:12px", text: "Reply to your client" }), seg, ta,
          h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: async () => { flash = (await copy(doc, replyText)) ? "Reply copied. Paste it into your message." : "Couldn't copy. Select the text and copy it yourself."; render(); } }, "Copy reply")));
      }
    }
    return card;
  }

  function render() {
    if (destroyed) return;
    panel.classList.toggle("open", isOpen);
    if (isOpen !== reportedOpen) { reportedOpen = isOpen; opts.onOpenChange?.(isOpen); }
    launcher.setAttribute("aria-label", "BriefReady");
    launcher.setAttribute("aria-expanded", String(isOpen));
    panel.replaceChildren(
      h("div", { class: "head" }, h("b", { text: "BriefReady" }), h("small", { text: `on ${site.label}` }), h("button", { class: "x", type: "button", "aria-label": "Close BriefReady", onclick: () => close() }, "×")),
      h("div", { class: "body", role: "region", "aria-live": "polite" },
        error ? h("p", { class: "err", role: "alert", text: error }) : null,
        flash ? h("p", { class: "note", role: "status", text: flash }) : null,
        conversationCard(), audit ? resultCard(audit) : null, scopeCard(),
        h("p", { class: "muted", text: "Only what you paste is sent, and only when you click. Emails and phone numbers are hidden from the AI." })),
    );
    flash = null; // shown once
    if (scrollTo) { const target = panel.querySelector("[data-scope]"); scrollTo = null; (target as HTMLElement | null)?.scrollIntoView?.({ block: "start" }); }
  }

  function open() { isOpen = true; render(); }
  function close() { isOpen = false; render(); }
  function toggle() { if (isOpen) close(); else open(); }
  function destroy() { destroyed = true; host.remove(); }

  render();
  void loadState();
  return { open, close, toggle, refresh: render, destroy };
}
