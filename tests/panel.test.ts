import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { mountPanel, type PanelHandle } from "../extcore/panel";
import { assemble } from "../stage3/assemble";
import { preScan } from "../prescan";
import { checkScope } from "../scope/check";
import type { AuditApiResponse } from "../app/api/audit/handler";
import type { ScopeApiResponse } from "../scope/handler";
import type { PanelApi, PanelStore, ThreadState } from "../extcore/types";
import type { LlmClient } from "../extract";

const noAi: LlmClient = { complete: async () => { throw new Error("503 outage"); } };
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

function fakeAuditResponse(text: string): AuditApiResponse {
  const scan = preScan(text);
  const items = [
    { category: "deliverable" as const, statement: "A booking portal", status: "confirmed" as const, quote: "booking portal", reason: "", decisionId: null },
    { category: "constraint" as const, statement: "Budget ₹50,000", status: "confirmed" as const, quote: "₹50,000", reason: "", decisionId: "budget" as const },
    { category: "date" as const, statement: "Live by 15 March 2027", status: "confirmed" as const, quote: "15 March 2027", reason: "", decisionId: "deadline" as const },
  ].filter((i) => text.includes(i.quote));
  const audit = assemble({ originalText: text, preScan: scan, extraction: { items, vagueTerms: [], questions: [] } });
  return { ok: true, mode: "ok", notice: null, extraction: { items, vagueTerms: [], questions: [] }, preScan: scan, audit, hidden: { emails: 0, phones: 0 } };
}

const MSG1 = "Hi, we need a booking portal for our clinic. Our budget is ₹50,000. We need it live by 15 March 2027.";
const MSG2 = "Looks good! Can you also add a live chat feature? We now need it live by 1 March 2027.";

function setup(pageHtml = "<body><p>SECRET page text that must never be sent</p></body>") {
  const dom = new JSDOM(pageHtml, { url: "http://localhost/mail" });
  const doc = dom.window.document;
  const calls: { audit: string[]; scope: string[] } = { audit: [], scope: [] };
  const api: PanelApi = {
    audit: async (text) => { calls.audit.push(text); return fakeAuditResponse(text); },
    scopeCheck: async (lock, message): Promise<ScopeApiResponse> => {
      calls.scope.push(message);
      const r = await checkScope(lock, message, noAi, () => "The AI isn't available.");
      return { ok: true, checkedAt: Date.now(), ...r };
    },
  };
  const memory = new Map<string, ThreadState>();
  const store: PanelStore = { get: async (k) => memory.get(k) ?? null, set: async (k, v) => { memory.set(k, v); } };
  const panel: PanelHandle = mountPanel({ site: { id: "gmail", label: "Gmail" }, api, store, appUrl: "https://example.test", doc, startOpen: true });
  const root = () => doc.querySelector("[data-briefready-panel]")!.shadowRoot!;
  const text = () => root().textContent ?? "";
  const btn = (label: RegExp) => [...root().querySelectorAll("button")].find((b) => label.test(b.textContent ?? "")) as HTMLButtonElement | undefined;
  const click = async (label: RegExp) => { const b = btn(label); assert.ok(b, `button ${label} not found`); b!.click(); await tick(); };
  const fill = (label: RegExp, value: string) => {
    const ta = [...root().querySelectorAll("textarea")].find((x) => label.test(x.getAttribute("aria-label") ?? "")) as HTMLTextAreaElement | undefined;
    assert.ok(ta, `textarea ${label} not found`);
    ta!.value = value; ta!.dispatchEvent(new dom.window.Event("input"));
  };
  return { dom, doc, calls, memory, panel, root, text, btn, click, fill };
}

describe("the panel (paste only)", () => {
  test("starts with a paste box, sends nothing, and never reads the page", async () => {
    const t = setup(); await tick();
    assert.match(t.text(), /paste it here/i);
    assert.match(t.text(), /never reads the page/i);
    assert.equal(t.calls.audit.length, 0);
    t.panel.destroy();
  });

  test("an empty box sends nothing and says what to do", async () => {
    const t = setup(); await tick();
    await t.click(/Check this message/);
    assert.equal(t.calls.audit.length, 0);
    assert.match(t.text(), /Paste the client's message first/);
    t.panel.destroy();
  });

  test("checking sends only what was pasted and shows the result", async () => {
    const t = setup(); await tick();
    t.fill(/Paste the client's message/, MSG1);
    await t.click(/Check this message/);
    assert.deepEqual(t.calls.audit, [MSG1]);
    assert.ok(!t.calls.audit[0]!.includes("SECRET"));
    assert.match(t.text(), /Questions to send/);
    assert.ok(t.btn(/Copy brief/));
    t.panel.destroy();
  });

  test("double-clicking Check sends one request", async () => {
    const t = setup(); await tick();
    t.fill(/Paste the client's message/, MSG1);
    const b = t.btn(/Check this message/)!; b.click(); b.click(); b.click(); await tick(60);
    assert.equal(t.calls.audit.length, 1);
    t.panel.destroy();
  });

  test("too long a paste is refused without sending", async () => {
    const t = setup(); await tick();
    t.fill(/Paste the client's message/, "x".repeat(20_001));
    await t.click(/Check this message/);
    assert.equal(t.calls.audit.length, 0);
    assert.match(t.text(), /too long/);
    t.panel.destroy();
  });

  test("lock, then paste the client's new message: alarm with proof and ready replies", async () => {
    const t = setup(); await tick();
    t.fill(/Paste the client's message/, MSG1);
    await t.click(/Check this message/);
    await t.click(/Lock as agreed scope/);
    assert.match(t.text(), /Agreed scope locked/);
    assert.match(t.text(), /3 agreed points/);
    assert.match(t.text(), /When the client writes again/);

    await t.click(/Check for changes/);
    assert.equal(t.calls.scope.length, 0, "nothing is sent for an empty box");
    assert.match(t.text(), /Paste the client's new message first/);

    t.fill(/Paste the client's new message/, MSG2);
    await t.click(/Check for changes/); await tick(50);
    assert.deepEqual(t.calls.scope, [MSG2]);
    assert.match(t.text(), /2 things go beyond what was agreed/);
    assert.match(t.text(), /live chat feature/);
    assert.match(t.text(), /Agreed: 15 March 2027 → Now: 1 March 2027/);
    const reply = t.root().querySelector("textarea[aria-label='Reply text']") as HTMLTextAreaElement;
    assert.match(reply.value, /new work beyond what we agreed|15 March 2027/);
    await t.click(/This is included/);
    assert.match((t.root().querySelector("textarea[aria-label='Reply text']") as HTMLTextAreaElement).value, /include this in the current scope/);
    t.panel.destroy();
  });

  test("the lock survives closing and reopening the page", async () => {
    const t = setup(); await tick();
    t.fill(/Paste the client's message/, MSG1);
    await t.click(/Check this message/); await t.click(/Lock as agreed scope/);
    const saved = [...t.memory.values()][0]!;
    assert.ok(saved.lock);
    t.panel.destroy();
    const dom2 = new JSDOM("<body></body>", { url: "http://localhost/mail" });
    const p2 = mountPanel({ site: { id: "gmail", label: "Gmail" }, api: { audit: async () => fakeAuditResponse(""), scopeCheck: async () => ({ ok: false, error: "x", status: 500 }) },
      store: { get: async () => saved, set: async () => {} }, appUrl: "x", doc: dom2.window.document, startOpen: true });
    await tick();
    assert.match(dom2.window.document.querySelector("[data-briefready-panel]")!.shadowRoot!.textContent ?? "", /Agreed scope locked/);
    p2.destroy();
  });

  test("unlocking needs a second click", async () => {
    const t = setup(); await tick();
    t.fill(/Paste the client's message/, MSG1);
    await t.click(/Check this message/); await t.click(/Lock as agreed scope/);
    await t.click(/^Unlock/);
    assert.match(t.text(), /Agreed scope locked/);
    await t.click(/Sure\? Click again/);
    assert.match(t.text(), /Protect what you agreed/);
    t.panel.destroy();
  });

  test("Start over clears the box, the result and the lock", async () => {
    const t = setup(); await tick();
    t.fill(/Paste the client's message/, MSG1);
    await t.click(/Check this message/); await t.click(/Lock as agreed scope/);
    await t.click(/Start over/);
    assert.doesNotMatch(t.text(), /Agreed scope locked|Questions to send/);
    assert.equal([...t.memory.values()][0]!.lock, undefined);
    t.panel.destroy();
  });

  test("a failed request shows a plain message and the button works again", async () => {
    const dom = new JSDOM("<body></body>", { url: "http://localhost/mail" });
    let fail = true;
    const p = mountPanel({ site: { id: "whatsapp", label: "WhatsApp Web" }, store: { get: async () => null, set: async () => {} }, appUrl: "x", doc: dom.window.document, startOpen: true,
      api: { audit: async (text) => { if (fail) throw new Error("offline"); return fakeAuditResponse(text); }, scopeCheck: async () => ({ ok: false, error: "x", status: 500 }) } });
    await tick();
    const root = () => dom.window.document.querySelector("[data-briefready-panel]")!.shadowRoot!;
    const ta = root().querySelector("textarea") as HTMLTextAreaElement; ta.value = MSG1; ta.dispatchEvent(new dom.window.Event("input"));
    const click = async (re: RegExp) => { ([...root().querySelectorAll("button")].find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement).click(); await tick(); };
    await click(/Check this message/);
    assert.match(root().textContent ?? "", /couldn't reach BriefReady/);
    assert.match(root().textContent ?? "", /WhatsApp Web/);
    fail = false;
    await click(/Check this message|Check again/);
    assert.match(root().textContent ?? "", /Questions to send/);
    p.destroy();
  });

  test("destroying the panel removes it", async () => {
    const t = setup(); await tick();
    t.panel.destroy();
    assert.equal(t.doc.querySelector("[data-briefready-panel]"), null);
  });
});
