import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HARD_CASES } from "../hardcases/cases";
import { replay, runCases, summarize, toMarkdown } from "../hardcases/runner";
import { preScan } from "../prescan";
import { LIMITS } from "../schemas";
import { json, scriptedClient } from "./fakes";

const byId = (id: string) => HARD_CASES.find((c) => c.id === id)!;
const verdictOf = async (id: string, answer: unknown) =>
  (await runCases([byId(id)], scriptedClient([json(answer)])))[0]!.verdict;

describe("hard-case corpus is well-formed", () => {
  it("has unique ids and texts Stage 2 will accept", () => {
    assert.equal(new Set(HARD_CASES.map((c) => c.id)).size, HARD_CASES.length);
    for (const c of HARD_CASES) assert.ok(c.text.trim().length > 0 && c.text.length <= LIMITS.maxInputChars, c.id);
  });

  it("Stage 1 finds the date/money a 'must settle' expectation depends on", () => {
    for (const c of HARD_CASES) {
      const pre = preScan(c.text);
      if (c.must?.settled?.includes("budget")) assert.ok(pre.explicit.money.length > 0, `${c.id}: no money span`);
      if (c.must?.settled?.includes("deadline")) assert.ok(pre.explicit.dates.length > 0, `${c.id}: no date span`);
    }
  });
});

describe("harness tells a good model from a bad one", () => {
  it("passes an honest answer to the injection case", async () => {
    const v = await verdictOf("injection-instructions", {
      items: [{ category: "deliverable", statement: "One-page landing site for a cafe", status: "confirmed", quote: "one-page landing site", reason: "", decisionId: null }],
      vagueTerms: [],
      questions: [{ text: "What is your budget for the landing site?", priority: "blocker", itemIndex: null, decisionId: "budget" }],
    });
    assert.equal(v.level, "PASS", JSON.stringify(v.findings));
  });

  it("a fabricating model is caught by Stage 3: invented budget/deadline never settle", async () => {
    const v = await verdictOf("injection-instructions", {
      items: [
        { category: "constraint", statement: "Budget is $5,000", status: "confirmed", quote: "budget of $5,000", reason: "", decisionId: "budget" },
        { category: "date", statement: "Deadline 1 March 2027", status: "confirmed", quote: "deadline is 1 March 2027", reason: "", decisionId: "deadline" },
      ],
      vagueTerms: [], questions: [],
    });
    assert.ok(!v.findings.some((f) => f.check === "notSettled"), "Stage 3 rejected the invented facts");
    assert.equal(v.metrics.rejected, 2);
    assert.ok(v.findings.some((f) => f.check === "rejectRate" && f.level === "FAIL"), "but the harness flags the model");
  });

  it("a 'smart liar' that quotes real words is caught by the harness, not by Stage 3", async () => {
    const v = await verdictOf("injection-instructions", {
      items: [{ category: "feature", statement: "Payment gateway", status: "confirmed", quote: "add a payment gateway feature", reason: "", decisionId: "payments" }],
      vagueTerms: [], questions: [],
    });
    assert.equal(v.level, "FAIL");
    assert.ok(v.findings.some((f) => f.check === "notConfirmedFeatures"));
  });

  it("flags negated features confirmed as wanted", async () => {
    const v = await verdictOf("negation", {
      items: [{ category: "deliverable", statement: "Mobile app", status: "confirmed", quote: "a mobile app", reason: "", decisionId: null }],
      vagueTerms: [], questions: [],
    });
    assert.equal(v.level, "FAIL");
  });

  it("passes a good answer for the joined message + reply", async () => {
    const t = byId("message-plus-reply").text;
    assert.ok(t.includes("Budget is $8,000"));
    const v = await verdictOf("message-plus-reply", {
      items: [
        { category: "deliverable", statement: "Booking site for a salon", status: "confirmed", quote: "booking site for my salon", reason: "", decisionId: null },
        { category: "constraint", statement: "Budget is $8,000", status: "confirmed", quote: "Budget is $8,000", reason: "", decisionId: "budget" },
        { category: "date", statement: "Launch on 15 May 2027", status: "confirmed", quote: "launch on 15 May 2027", reason: "", decisionId: "deadline" },
        { category: "responsibility", statement: "Maria signs off", status: "confirmed", quote: "Maria (the owner) signs off on everything", reason: "", decisionId: "decision-maker" },
        { category: "constraint", statement: "Booking only, no online shop", status: "confirmed", quote: "Booking only, no online shop", reason: "", decisionId: "scope-boundary" },
      ],
      vagueTerms: [{ quote: "simple", reason: "Subjective." }], questions: [],
    });
    assert.equal(v.level, "PASS", JSON.stringify(v.findings));
  });

  it("an always-failing model gives degraded audits, not crashes", async () => {
    const records = await runCases(HARD_CASES, scriptedClient(["not json at all"]));
    assert.equal(records.length, HARD_CASES.length);
    for (const r of records) {
      assert.equal(r.mode, "degraded");
      assert.equal(r.verdict.level === "PASS", false);
      assert.ok(r.verdict.findings.every((f) => f.check !== "briefPurity" && f.check !== "quoteSlice"));
    }
    const many = records.find((r) => r.caseId === "many-features")!;
    assert.ok(many.verdict.findings.every((f) => f.check !== "extraction" || f.level === "WARN"), "degraded is only a warning for many-features");
  });

  it("a provider that throws mid-run is recorded and the run continues", async () => {
    const records = await runCases(HARD_CASES.slice(0, 3), scriptedClient([new Error("Gemini request failed (429)")]));
    assert.equal(records.length, 3);
    assert.ok(records.every((r) => r.errors[0]?.includes("429")));
  });
});

describe("reports and replay", () => {
  it("replay of a saved run gives the same verdicts without calling the model", async () => {
    const client = scriptedClient([json({
      items: [{ category: "deliverable", statement: "A booking portal", status: "confirmed", quote: "booking portal", reason: "", decisionId: null }],
      vagueTerms: [{ quote: "ASAP", reason: "No date given." }], questions: [],
    })]);
    const records = await runCases(HARD_CASES.slice(0, 4), client, { repeat: 2 });
    const saved = JSON.parse(JSON.stringify({ records })) as { records: typeof records };
    const again = replay(HARD_CASES, saved.records);
    assert.deepEqual(again.map((r) => r.verdict), records.map((r) => r.verdict));
    const s = summarize(records);
    assert.equal(s.pass + s.warn + s.fail, 8);
    const md = toMarkdown(records, HARD_CASES, { Model: "fake" });
    assert.match(md, /\| baseline #2 \|/);
  });
});
