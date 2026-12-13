import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assemble } from "../assemble";
import { cleanConfirmations, inactiveConfirmations, targetForItem, targetKey } from "../confirmations";
import type { AssembleInput, UserConfirmation } from "../types";
import { extraction, input, item, preScanFor, untrusted } from "./helpers";

const text = "Need a simple, modern booking portal ASAP, should be fast and easy to manage.";
const preScan = preScanFor(text, [["simple", "style"], ["modern", "style"], ["ASAP", "time"], ["fast", "quality"], ["easy to manage", "usability"]]);
const ex = extraction(
  [
    item({ category: "deliverable", statement: "Booking portal", status: "confirmed", quote: "booking portal" }),
    item({ category: "date", statement: "LLM_WANTS_IT_FAST", status: "unclear", quote: "ASAP", reason: "No date", decisionId: "deadline" }),
    item({ category: "feature", statement: "Easy to manage", status: "unclear", quote: "easy to manage", reason: "Vague" }),
  ],
  [],
  [
    { text: "When exactly do you need it live?", priority: "blocker", itemIndex: 1, decisionId: "deadline" },
    { text: "Who manages the portal day to day?", priority: "scope", itemIndex: 2, decisionId: null },
  ],
);
const run = (userConfirmations?: UserConfirmation[]) => {
  const base: AssembleInput = input(text, ex, preScan, { maxQuestions: 50 });
  return assemble(userConfirmations ? { ...base, userConfirmations } : base);
};

describe("user confirmations ('Mark confirmed')", () => {
  it("confirming a decision settles it and puts the person's note in the brief", () => {
    const r = run([{ target: { kind: "decision", decisionId: "deadline" }, note: "Launch on 1 March 2027 (agreed on call)" }]);
    const deadline = r.decisions.find((d) => d.id === "deadline");
    assert.equal(deadline?.state, "settled");
    const it0 = r.items.find((i) => i.decisionId === "deadline");
    assert.equal(it0?.status, "confirmed");
    assert.equal(it0?.originalStatus, "unclear");
    assert.deepEqual(it0?.confirmedByUser, { note: "Launch on 1 March 2027 (agreed on call)" });
    assert.match(r.brief.markdown, /## Dates\n- Launch on 1 March 2027 \(agreed on call\) {2}_\(confirmed by you\)_\n/);
    assert.ok(!r.brief.markdown.includes("LLM_WANTS_IT_FAST"));
    assert.ok(!r.brief.markdown.includes("Deadline: To be confirmed"));
    assert.equal(r.stats.downgraded, 0, "a person's confirmation is not a downgrade");
  });

  it("confirming a system 'not mentioned' decision works too (budget)", () => {
    const r = run([{ target: { kind: "decision", decisionId: "budget" }, note: "Budget $4,000" }]);
    const budget = r.items.find((i) => i.decisionId === "budget");
    assert.equal(budget?.source, "system");
    assert.equal(budget?.status, "confirmed");
    assert.equal(r.decisions.find((d) => d.id === "budget")?.state, "settled");
    assert.ok(!r.readiness.unresolvedBlockers.includes("budget"));
  });

  it("removes every question about a confirmed decision or item", () => {
    const before = run();
    assert.ok(before.questions.some((q) => q.decisionId === "deadline"));
    const after = run([
      { target: { kind: "decision", decisionId: "deadline" }, note: "1 March 2027" },
      { target: { kind: "quote", category: "feature", quote: "easy to manage" }, note: "Admin panel for 2 staff" },
    ]);
    assert.ok(!after.questions.some((q) => q.decisionId === "deadline"));
    assert.ok(!after.questions.some((q) => q.text === "Who manages the portal day to day?"));
    assert.ok(after.readiness.score > before.readiness.score);
  });

  it("matches quotes ignoring case and spacing, and survives new item ids", () => {
    const r = run([{ target: { kind: "quote", category: "feature", quote: "Easy  to MANAGE" }, note: "Admin panel" }]);
    assert.equal(r.items.find((i) => i.quote === "easy to manage")?.status, "confirmed");
  });

  it("the latest confirmation for the same target wins", () => {
    const r = run([
      { target: { kind: "decision", decisionId: "deadline" }, note: "1 March" },
      { target: { kind: "decision", decisionId: "deadline" }, note: "15 March 2027" },
    ]);
    assert.equal(r.items.find((i) => i.decisionId === "deadline")?.statement, "15 March 2027");
  });

  it("ignores targets that match nothing and malformed entries", () => {
    const junk = untrusted<UserConfirmation[]>([
      null, { note: "x" }, { target: { kind: "decision", decisionId: "other" }, note: "x" },
      { target: { kind: "decision", decisionId: "budget" }, note: "   " },
      { target: { kind: "quote", category: "feature", quote: "not in the text" }, note: "x" },
    ]);
    assert.deepEqual(run(junk), run());
    assert.equal(cleanConfirmations(junk).length, 1);
  });

  it("does not override a decision already settled by a verified quote", () => {
    const t = "Launch on 14 March 2027.";
    const r = assemble({
      ...input(t, extraction([item({ category: "date", statement: "Launch 14 March 2027", status: "confirmed", quote: "Launch on 14 March 2027", decisionId: "deadline" })]), preScanFor(t, [], ["14 March 2027"])),
      userConfirmations: [{ target: { kind: "decision", decisionId: "deadline" }, note: "something else" }],
    });
    assert.equal(r.items[0]?.statement, "Launch 14 March 2027");
    assert.equal(r.items[0]?.confirmedByUser, undefined);
  });

  it("gives the UI a stable target and key for each item", () => {
    const r = run();
    const asap = r.items.find((i) => i.quote === "ASAP")!;
    const feature = r.items.find((i) => i.quote === "easy to manage")!;
    assert.deepEqual(targetForItem(asap), { kind: "decision", decisionId: "deadline" });
    assert.equal(targetKey(targetForItem(feature)!), "quote:feature:easy to manage");
  });

  it("the client's own written words replace a person's earlier note for the same decision", () => {
    const t = "Budget is flexible.\n\n--- Client reply (6 Dec) ---\nBudget is $6,000.";
    const ex2 = extraction([
      item({ category: "constraint", statement: "Budget is flexible", status: "unclear", quote: "Budget is flexible", reason: "No amount", decisionId: "budget" }),
      item({ category: "constraint", statement: "Budget is $6,000", status: "confirmed", quote: "Budget is $6,000", decisionId: "budget" }),
    ]);
    const mine: UserConfirmation[] = [{ target: { kind: "decision", decisionId: "budget" }, note: "$5,000 agreed on a call" }];
    const r = assemble({ ...input(t, ex2, preScanFor(t, [], [], ["$6,000"])), userConfirmations: mine });
    assert.equal(r.items.filter((i) => i.confirmedByUser).length, 0);
    assert.ok(!r.brief.markdown.includes("$5,000"));
    assert.match(r.brief.markdown, /Budget is \$6,000/);
    assert.equal(inactiveConfirmations(mine, r.items).length, 1);
    assert.equal(inactiveConfirmations(mine, run(mine).items).length, 0);
  });

  it("is deterministic", () => {
    const c: UserConfirmation[] = [{ target: { kind: "decision", decisionId: "hosting" }, note: "We host on Vercel" }];
    assert.equal(JSON.stringify(run(c)), JSON.stringify(run(c)));
  });
});
