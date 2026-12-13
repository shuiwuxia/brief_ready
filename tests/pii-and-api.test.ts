import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { maskPII, unmaskDeep } from "../pii";
import { handleAudit, friendlyNotice } from "../app/api/audit/handler";
import { scriptedClient, json } from "./fakes";

describe("PII masking", () => {
  it("hides emails and phone numbers, the same value gets the same token", () => {
    const m = maskPII("Mail jo.smith+work@acme.co.uk or call +44 20 7946 0958. Again: jo.smith+work@acme.co.uk, (020) 7946-0959.");
    assert.equal(m.text, "Mail [email 1] or call [phone 1]. Again: [email 1], [phone 2].");
    assert.deepEqual(m.counts, { emails: 1, phones: 2 });
    assert.equal(m.tokens.get("[phone 1]"), "+44 20 7946 0958");
  });

  it("leaves dates, prices, years and short numbers alone", () => {
    const t = "Launch 30/06/2027 or 2027-03-01, budget $15,000 or ₹20,000, 3 pages, order 12345678, Q3 2027.";
    assert.equal(maskPII(t).text, t);
  });

  it("puts values back everywhere in the model's answer", () => {
    const { tokens } = maskPII("Call me on 9876543210");
    const back = unmaskDeep({ items: [{ quote: "Call me on [phone 1]", n: 1, x: null }] }, tokens);
    assert.deepEqual(back, { items: [{ quote: "Call me on 9876543210", n: 1, x: null }] });
  });
});

const TEXT = "Need a booking portal. Contact priya@clinic.example or 98765 43210.";

describe("POST /api/audit handler", () => {
  it("rejects empty and oversized messages with a friendly error", async () => {
    const c = () => scriptedClient([]);
    assert.deepEqual(await handleAudit({ text: "  " }, c), { ok: false, error: "Paste the client's message first.", status: 400 });
    const long = await handleAudit({ text: "x".repeat(20_001) }, c);
    assert.ok(!long.ok && long.error.startsWith("This message is too long"));
    assert.ok(!(await handleAudit(null, c)).ok);
  });

  it("masks PII by default, the model never sees it, quotes still verify", async () => {
    const client = scriptedClient([(args) => {
      assert.ok(!args.user.includes("priya@clinic.example"));
      assert.ok(args.user.includes("[email 1]") && args.user.includes("[phone 1]"));
      return json({
        items: [
          { category: "deliverable", statement: "Booking portal", status: "confirmed", quote: "booking portal", reason: "", decisionId: null },
          { category: "responsibility", statement: "Contact person", status: "confirmed", quote: "Contact [email 1]", reason: "", decisionId: null },
        ],
        vagueTerms: [], questions: [],
      });
    }]);
    const r = await handleAudit({ text: TEXT }, () => client);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.mode, "ok");
    assert.deepEqual(r.hidden, { emails: 1, phones: 1 });
    assert.equal(r.audit.rejected.length, 0);
    assert.equal(r.audit.items.find((i) => i.category === "responsibility")?.quote, "Contact priya@clinic.example");
    assert.equal(r.extraction?.items[1]?.quote, "Contact priya@clinic.example");
  });

  it("maskPII: false sends the text as is", async () => {
    const client = scriptedClient([(args) => {
      assert.ok(args.user.includes("priya@clinic.example"));
      return json({ items: [], vagueTerms: [], questions: [] });
    }]);
    const r = await handleAudit({ text: TEXT, maskPII: false }, () => client);
    assert.ok(r.ok && r.hidden.emails === 0);
  });

  it("a missing API key gives a degraded audit with a plain notice, not a crash", async () => {
    const r = await handleAudit({ text: TEXT }, () => { throw new Error("Set LLM_PROVIDER, LLM_API_KEY and LLM_MODEL"); });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.mode, "degraded");
    assert.match(r.notice ?? "", /isn't set up yet/);
    assert.equal(r.audit.decisions.length, 16);
    assert.equal(r.extraction, null);
  });

  it("maps provider errors to plain notices", () => {
    assert.match(friendlyNotice(["Model call failed: Gemini request failed (429) quota"]), /busy/);
    assert.match(friendlyNotice(["Model call failed: Gemini request failed (403)"]), /refused our key/);
    assert.match(friendlyNotice(["Model call failed: fetch failed"]), /couldn't reach/);
    assert.match(friendlyNotice(["items.0.quote: needs a quote"]), /didn't pass our checks/);
    assert.match(friendlyNotice(["weird"]), /Something went wrong/);
  });
});
