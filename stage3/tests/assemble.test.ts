import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assemble } from "../assemble";
import { STANDARD_DECISIONS } from "../constants";
import type { AssembleInput, AuditResult, ExtractionResponse, LlmItem, PreScanResult } from "../types";
import { extraction, input, item, preScanFor, untrusted } from "./helpers";

function decision(result: AuditResult, id: string) {
  const d = result.decisions.find((x) => x.id === id);
  assert.ok(d, `decision ${id} should exist`);
  return d;
}

function llmItems(result: AuditResult) {
  return result.items.filter((i) => i.source === "llm");
}

// ---------------------------------------------------------------------------
// Worked example from the spec
// ---------------------------------------------------------------------------

describe("worked example: simple, modern booking portal ASAP", () => {
  const text = "Need a simple, modern booking portal ASAP, should be fast and easy to manage.";
  const preScan = preScanFor(text, [
    ["simple", "style"], ["modern", "style"], ["ASAP", "time"], ["fast", "quality"], ["easy to manage", "usability"],
  ]);
  const ex = extraction(
    [
      item({ category: "deliverable", statement: "Booking portal", status: "confirmed", quote: "booking portal" }),
      item({ category: "date", statement: "Delivery as soon as possible", status: "confirmed", quote: "ASAP", decisionId: "deadline" }),
      item({ category: "feature", statement: "Admin tools that are easy to manage", status: "unclear", quote: "easy to manage", reason: "Vague" }),
      item({ category: "constraint", statement: "Budget is $10,000", status: "confirmed", quote: "budget of $10,000", decisionId: "budget" }),
      item({ category: "constraint", statement: "Budget", status: "missing", decisionId: "budget", reason: "Not mentioned" }),
    ],
    [
      { quote: "Modern", reason: "Style word" },
      { quote: "affordable", reason: "Invented" },
    ],
    [
      { text: "What date do you need the portal live by?", priority: "blocker", itemIndex: 1, decisionId: "deadline" },
      { text: "Is $10,000 right?", priority: "blocker", itemIndex: 3, decisionId: null },
    ],
  );
  const result = assemble(input(text, ex, preScan));

  it("has exactly one confirmed item: the booking portal deliverable", () => {
    const confirmed = result.items.filter((i) => i.status === "confirmed");
    assert.equal(confirmed.length, 1);
    const portal = confirmed[0];
    assert.ok(portal);
    assert.equal(portal.category, "deliverable");
    assert.equal(portal.id, "d1");
    assert.equal(portal.quote, "booking portal");
    assert.equal(text.slice(portal.start ?? 0, portal.end ?? 0), "booking portal");
  });

  it("downgrades the ASAP deadline and rejects the invented budget", () => {
    const asap = result.items.find((i) => i.quote === "ASAP");
    assert.equal(asap?.status, "unclear");
    assert.equal(asap?.originalStatus, "confirmed");
    assert.equal(asap?.downgradeReason, 'Contains the vague term "ASAP"');
    assert.ok(result.rejected.some((r) => r.kind === "item" && r.index === 3 && r.code === "QUOTE_NOT_FOUND"));
    assert.ok(result.rejected.some((r) => r.kind === "vagueTerm" && r.claimedQuote === "affordable"));
  });

  it("lists the vague terms simple, modern, ASAP, fast, easy to manage", () => {
    assert.deepEqual(result.vagueTerms.map((v) => v.term), ["simple", "modern", "ASAP", "fast", "easy to manage"]);
    assert.deepEqual(result.vagueTerms.map((v) => v.source), ["scan", "both", "scan", "scan", "scan"]);
  });

  it("reports deadline as unclear or missing and budget as missing", () => {
    assert.ok(["unclear", "missing"].includes(decision(result, "deadline").state));
    assert.equal(decision(result, "budget").state, "missing");
  });

  it("is Blocked, capped at 59", () => {
    assert.equal(result.readiness.label, "Blocked");
    assert.ok(result.readiness.score <= 59);
    assert.deepEqual(result.readiness.unresolvedBlockers, ["budget", "deadline", "decision-maker", "scope-boundary"]);
  });

  it("has a brief whose Dates section says To be confirmed", () => {
    const dates = result.brief.sections.find((s) => s.title === "Dates");
    assert.equal(dates?.toBeConfirmed, true);
    assert.match(result.brief.markdown, /## Dates\n- To be confirmed\n/);
    assert.match(result.brief.markdown, /## Deliverables\n- Booking portal {2}_\(client wrote: "booking portal"\)_\n/);
    assert.match(result.brief.markdown, /- Deadline: To be confirmed/);
  });

  it("drops the question that points at the rejected budget item and keeps the LLM deadline wording", () => {
    assert.ok(!result.questions.some((q) => q.text === "Is $10,000 right?"));
    const deadlineQ = result.questions.find((q) => q.decisionId === "deadline");
    assert.equal(deadlineQ?.text, "What date do you need the portal live by?");
    assert.equal(deadlineQ?.itemId, "t1");
    assert.equal(result.stats.droppedQuestions, 1);
  });
});

describe("vague-term merging", () => {
  it("keeps the longer span on overlap and marks it as both", () => {
    const text = "Make it easy to manage please.";
    const preScan = preScanFor(text, [["easy", "usability"]]);
    const result = assemble(input(text, extraction([], [{ quote: "easy to manage", reason: "vague" }]), preScan));
    assert.equal(result.vagueTerms.length, 1);
    const term = result.vagueTerms[0];
    assert.equal(term?.term, "easy to manage");
    assert.equal(term?.source, "both");
    assert.equal(term?.category, "usability"); // scan metadata wins
  });

  it("lets one longer LLM span absorb several overlapping scan terms", () => {
    const text = "Need a simple, modern site.";
    const preScan = preScanFor(text, [["simple", "style"], ["modern", "style"]]);
    const result = assemble(input(text, extraction([], [{ quote: "simple, modern", reason: "style" }]), preScan));
    assert.deepEqual(result.vagueTerms.map((v) => [v.term, v.source, v.category]), [["simple, modern", "both", "style"]]);
  });

  it("labels LLM-only terms with category llm and a generic question", () => {
    const text = "We want something premium.";
    const result = assemble(input(text, extraction([], [{ quote: "premium", reason: "vague" }])));
    assert.equal(result.vagueTerms[0]?.category, "llm");
    assert.equal(result.vagueTerms[0]?.source, "llm");
    assert.match(result.vagueTerms[0]?.question ?? "", /"premium"/);
  });
});

// ---------------------------------------------------------------------------
// Downgrades
// ---------------------------------------------------------------------------

describe("automatic downgrades", () => {
  it("a confirmed deadline quoted as 'soon' becomes unclear", () => {
    const text = "We need the site soon.";
    const preScan = preScanFor(text, [["soon", "time"]]);
    const ex = extraction([item({ category: "date", statement: "Launch soon", status: "confirmed", quote: "soon", decisionId: "deadline" })]);
    const r = assemble(input(text, ex, preScan));
    const it0 = llmItems(r)[0];
    assert.equal(it0?.status, "unclear");
    assert.equal(it0?.originalStatus, "confirmed");
    assert.equal(it0?.downgradeReason, 'Contains the vague term "soon"');
    assert.equal(decision(r, "deadline").state, "unclear");
    assert.equal(r.stats.downgraded, 1);
  });

  it("a confirmed date item with no explicit date becomes unclear", () => {
    const text = "It must be ready before the summer launch event.";
    const ex = extraction([item({ category: "date", statement: "Before the summer launch event", status: "confirmed", quote: "before the summer launch event" })]);
    const r = assemble(input(text, ex));
    assert.equal(llmItems(r)[0]?.status, "unclear");
    assert.equal(llmItems(r)[0]?.downgradeReason, "No explicit date given");
  });

  it("a confirmed date item that overlaps an explicit date stays confirmed", () => {
    const text = "Go live on 14 March 2027 please.";
    const preScan = preScanFor(text, [], ["14 March 2027"]);
    const ex = extraction([item({ category: "date", statement: "Go live 14 March 2027", status: "confirmed", quote: "go live on 14 March 2027", decisionId: "deadline" })]);
    const r = assemble(input(text, ex, preScan));
    assert.equal(llmItems(r)[0]?.status, "confirmed");
    assert.equal(decision(r, "deadline").state, "settled");
  });

  it("does not settle a deadline from a relative date that Stage 1 reports as a date", () => {
    for (const [text, quote] of [["Send it by next Friday please.", "by next Friday"], ["Deliver in 2 weeks.", "in 2 weeks"], ["Ship in Q3.", "Ship in Q3"]] as const) {
      const preScan = preScanFor(text, [], [quote.replace(/^Ship /, "")]);
      const ex = extraction([item({ category: "date", statement: "Deadline", status: "confirmed", quote, decisionId: "deadline" })]);
      const r = assemble(input(text, ex, preScan));
      assert.equal(llmItems(r)[0]?.status, "unclear", text);
      assert.match(llmItems(r)[0]?.downgradeReason ?? "", /relative date, not a calendar date/);
      assert.equal(decision(r, "deadline").state, "unclear");
    }
  });

  it("accepts calendar dates in all common formats", () => {
    for (const d of ["15 March 2027", "March 20", "05/04/2027", "2027-03-01", "30.06.2027"]) {
      const text = `Launch ${d}.`;
      const ex = extraction([item({ category: "date", statement: "Launch date", status: "confirmed", quote: `Launch ${d}`, decisionId: "deadline" })]);
      const r = assemble(input(text, ex, preScanFor(text, [], [d])));
      assert.equal(llmItems(r)[0]?.status, "confirmed", d);
    }
  });

  it("respects downgradeOnVague: false for non-date items", () => {
    const text = "A modern design.";
    const preScan = preScanFor(text, [["modern", "style"]]);
    const ex = extraction([item({ category: "feature", statement: "Modern design", status: "confirmed", quote: "modern design" })]);
    const r = assemble(input(text, ex, preScan, { downgradeOnVague: false }));
    assert.equal(llmItems(r)[0]?.status, "confirmed");
  });

  it("does not let a confirmed item settle the deadline or budget without an explicit date or amount", () => {
    const text = "We need a booking portal.";
    const ex = extraction([
      item({ category: "constraint", statement: "Deadline: 1 March", status: "confirmed", quote: "booking portal", decisionId: "deadline" }),
      item({ category: "constraint", statement: "Budget is fine", status: "confirmed", quote: "We need", decisionId: "budget" }),
    ]);
    const r = assemble(input(text, ex));
    assert.equal(decision(r, "deadline").state, "unclear");
    assert.equal(decision(r, "budget").state, "unclear");
    assert.equal(r.stats.confirmed, 0);
  });

  it("downgrades a confirmed item whose statement adds numbers the quote does not contain", () => {
    const text = "We need a booking portal.";
    const ex = extraction([item({ category: "deliverable", statement: "Booking portal with 12 pages", status: "confirmed", quote: "booking portal" })]);
    const r = assemble(input(text, ex));
    assert.equal(llmItems(r)[0]?.status, "unclear");
    assert.match(llmItems(r)[0]?.downgradeReason ?? "", /"12"/);
  });
});

// ---------------------------------------------------------------------------
// Rejection rules
// ---------------------------------------------------------------------------

describe("rejections", () => {
  const text = "We need a booking portal for the salon.";

  it("rejects a missing item that carries a quote", () => {
    const ex = extraction([item({ category: "constraint", statement: "Budget", status: "missing", quote: "booking portal", decisionId: "budget" })]);
    const r = assemble(input(text, ex));
    assert.equal(r.rejected[0]?.code, "INVALID_STATUS_QUOTE_COMBO");
    assert.equal(r.rejected[0]?.claimedStatus, "missing");
    assert.equal(r.rejected[0]?.claimedQuote, "booking portal");
    assert.equal(llmItems(r).length, 0);
  });

  it("rejects confirmed/unclear items with no quote, short quotes, partial words and fabrications", () => {
    const ex = extraction([
      item({ category: "feature", statement: "A", status: "confirmed", quote: null }),
      item({ category: "feature", statement: "B", status: "unclear", quote: "a " }),
      item({ category: "feature", statement: "C", status: "confirmed", quote: "port" }),
      item({ category: "feature", statement: "D", status: "confirmed", quote: "online payments" }),
    ]);
    const r = assemble(input(text, ex));
    assert.deepEqual(r.rejected.map((x) => x.code), ["QUOTE_MISSING", "QUOTE_TOO_SHORT", "QUOTE_PARTIAL_WORD", "QUOTE_NOT_FOUND"]);
    assert.deepEqual(r.rejected.map((x) => x.index), [0, 1, 2, 3]);
    assert.ok(r.rejected.every((x) => x.message.length > 0));
  });

  it("drops questions that point at rejected items or out of range, keeps decision-only questions", () => {
    const ex = extraction(
      [
        item({ category: "deliverable", statement: "Booking portal", status: "confirmed", quote: "booking portal" }),
        item({ category: "feature", statement: "Payments", status: "confirmed", quote: "Stripe checkout" }),
      ],
      [],
      [
        { text: "Which payment provider?", priority: "scope", itemIndex: 1, decisionId: null },
        { text: "Out of range?", priority: "scope", itemIndex: 99, decisionId: null },
        { text: "Negative?", priority: "scope", itemIndex: -1, decisionId: "payments" },
        { text: "Who hosts the site?", priority: "scope", itemIndex: null, decisionId: "hosting" },
        { text: "How many staff need logins?", priority: "scope", itemIndex: 0, decisionId: null },
      ],
    );
    const r = assemble(input(text, ex));
    const texts = r.questions.map((q) => q.text);
    assert.ok(!texts.includes("Which payment provider?"));
    assert.ok(!texts.includes("Out of range?"));
    assert.ok(!texts.includes("Negative?"));
    assert.equal(r.stats.droppedQuestions, 3);
    const all = assemble(input(text, ex, preScanFor(text), { maxQuestions: 50 }));
    assert.ok(all.questions.some((q) => q.text === "Who hosts the site?" && q.decisionId === "hosting"));
    assert.ok(all.questions.some((q) => q.text === "How many staff need logins?" && q.itemId === "d1"));
  });
});

// ---------------------------------------------------------------------------
// Coverage and decisions
// ---------------------------------------------------------------------------

describe("decision coverage", () => {
  it("every standard decision gets a state, in constants order; unmentioned ones are missing", () => {
    const text = "We need a booking portal.";
    const r = assemble(input(text, extraction([item({ category: "deliverable", statement: "Booking portal", status: "confirmed", quote: "booking portal" })])));
    assert.deepEqual(r.decisions.map((d) => d.id), STANDARD_DECISIONS.map((d) => d.id));
    for (const d of r.decisions) {
      assert.equal(d.state, "missing");
      assert.equal(d.itemIds.length, 1);
      const sys = r.items.find((i) => i.id === d.itemIds[0]);
      assert.equal(sys?.source, "system");
      assert.equal(sys?.status, "missing");
      assert.equal(sys?.quote, null);
    }
    assert.equal(r.items.find((i) => i.decisionId === "budget")?.statement, "Budget has not been stated");
  });

  it("does not create a system item when the LLM already reported the decision (even as missing)", () => {
    const text = "We need a booking portal.";
    const r = assemble(input(text, extraction([item({ category: "constraint", statement: "No budget given", status: "missing", decisionId: "budget" })])));
    const budgetItems = r.items.filter((i) => i.decisionId === "budget");
    assert.equal(budgetItems.length, 1);
    assert.equal(budgetItems[0]?.source, "llm");
    assert.equal(decision(r, "budget").state, "missing");
  });

  it("assigns ids per category prefix in input order, system items after", () => {
    const text = "A booking portal and a calendar view and an admin panel.";
    const r = assemble(input(text, extraction([
      item({ category: "deliverable", statement: "Booking portal", status: "confirmed", quote: "booking portal" }),
      item({ category: "feature", statement: "Calendar view", status: "confirmed", quote: "calendar view" }),
      item({ category: "deliverable", statement: "Admin panel", status: "confirmed", quote: "admin panel" }),
    ])));
    assert.deepEqual(llmItems(r).map((i) => i.id), ["d1", "f1", "d2"]);
    const ids = r.items.map((i) => i.id);
    assert.equal(new Set(ids).size, ids.length, "ids are unique");
    assert.equal(r.items.find((i) => i.decisionId === "user-roles")?.id, "f2");
  });
});

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

describe("client questions", () => {
  const text = "Need a booking portal ASAP, budget flexible, something like Calendly.";
  const preScan = preScanFor(text, [["ASAP", "time"], ["budget flexible", "budget"], ["something like", "reference"]]);

  it("never cuts a blocker question, even with maxQuestions = 1", () => {
    const r = assemble(input(text, extraction(), preScan, { maxQuestions: 1 }));
    const blockers = r.questions.filter((q) => q.priority === "blocker");
    assert.deepEqual(blockers.map((q) => q.decisionId), ["budget", "deadline", "decision-maker", "scope-boundary"]);
    assert.equal(r.questions.length, 4);
  });

  it("fills the remaining room up to the cap, sorted by priority then decision order", () => {
    const r = assemble(input(text, extraction(), preScan, { maxQuestions: 6 }));
    assert.equal(r.questions.length, 6);
    assert.deepEqual(r.questions.map((q) => q.id), ["q1", "q2", "q3", "q4", "q5", "q6"]);
    assert.deepEqual(r.questions.slice(4).map((q) => q.priority), ["scope", "scope"]);
    assert.equal(r.questions[4]?.decisionId, "platform");
  });

  it("allows at most one question per decision and prefers the vague-term question over the fallback", () => {
    const r = assemble(input(text, extraction(), preScan, { maxQuestions: 50 }));
    const perDecision = new Map<string, number>();
    for (const q of r.questions) if (q.decisionId) perDecision.set(q.decisionId, (perDecision.get(q.decisionId) ?? 0) + 1);
    assert.ok([...perDecision.values()].every((n) => n === 1));
    assert.equal(r.questions.find((q) => q.decisionId === "deadline")?.text, 'What exactly do you mean by "ASAP"?');
  });

  it("raises an LLM question about a blocker decision to blocker priority", () => {
    const r = assemble(input(text, extraction([], [], [
      { text: "Who signs off?", priority: "detail", itemIndex: null, decisionId: "decision-maker" },
    ]), preScan, { maxQuestions: 0 }));
    const q = r.questions.find((x) => x.decisionId === "decision-maker");
    assert.equal(q?.text, "Who signs off?");
    assert.equal(q?.priority, "blocker");
  });

  it("de-duplicates by normalised text", () => {
    const r = assemble(input("A booking portal.", extraction([], [], [
      { text: "Any preferred colours?", priority: "detail", itemIndex: null, decisionId: "other" },
      { text: "any preferred colours", priority: "detail", itemIndex: null, decisionId: "other" },
    ]), preScanFor("A booking portal."), { maxQuestions: 50 }));
    assert.equal(r.questions.filter((q) => /colours/i.test(q.text)).length, 1);
  });
});

// ---------------------------------------------------------------------------
// Readiness
// ---------------------------------------------------------------------------

const FULL_TEXT = [
  "We need a booking portal for web. Budget is $5,000. Deadline is 1 March 2027.",
  "Anna signs off. Booking only, no shop. Admins and customers. Login with email.",
  "Payments via Stripe. Sync with Google Calendar. We supply all copy and photos.",
  "We have a logo. You host it on our domain. Must meet GDPR. We will test it.",
  "Support for 3 months. English only.",
].join("\n");

function fullItems(skipBudget = false): LlmItem[] {
  const c = (category: LlmItem["category"], quote: string, decisionId: LlmItem["decisionId"]): LlmItem =>
    item({ category, statement: quote, status: "confirmed", quote, decisionId });
  const items: LlmItem[] = [
    c("deliverable", "booking portal", null),
    c("constraint", "Budget is $5,000", "budget"),
    c("date", "Deadline is 1 March 2027", "deadline"),
    c("responsibility", "Anna signs off", "decision-maker"),
    c("constraint", "Booking only, no shop", "scope-boundary"),
    c("constraint", "for web", "platform"),
    c("feature", "Admins and customers", "user-roles"),
    c("feature", "Login with email", "auth"),
    c("feature", "Payments via Stripe", "payments"),
    c("feature", "Sync with Google Calendar", "integrations"),
    c("responsibility", "We supply all copy and photos", "content"),
    c("responsibility", "We have a logo", "design-assets"),
    c("responsibility", "You host it on our domain", "hosting"),
    c("constraint", "Must meet GDPR", "legal"),
    c("responsibility", "We will test it", "testing"),
    c("responsibility", "Support for 3 months", "maintenance"),
    c("constraint", "English only", "languages"),
  ];
  return skipBudget ? items.filter((i) => i.decisionId !== "budget") : items;
}

const FULL_PRESCAN: PreScanResult = preScanFor(FULL_TEXT, [], ["1 March 2027"], ["$5,000"]);

describe("readiness", () => {
  it("scores 100 / Ready when everything is settled and nothing is vague", () => {
    const r = assemble(input(FULL_TEXT, extraction(fullItems()), FULL_PRESCAN));
    assert.equal(r.stats.confirmed, 17);
    assert.ok(r.decisions.every((d) => d.state === "settled"));
    assert.equal(r.readiness.score, 100);
    assert.equal(r.readiness.label, "Ready");
    assert.deepEqual(r.readiness.breakdown, { coverage: 1, clarity: 1, ownership: 1 });
    assert.equal(r.questions.length, 0);
    assert.match(r.brief.markdown, /## Open decisions\n- All standard decisions are settled\./);
  });

  it("caps the score at 59 and labels it Blocked when one blocker is unresolved", () => {
    const r = assemble(input(FULL_TEXT, extraction(fullItems(true)), FULL_PRESCAN));
    // raw would be round(100 * (0.5 * 30/33 + 0.3 + 0.2)) = 95
    assert.equal(r.readiness.score, 59);
    assert.equal(r.readiness.label, "Blocked");
    assert.deepEqual(r.readiness.unresolvedBlockers, ["budget"]);
    assert.equal(r.readiness.breakdown.coverage, Math.round((30 / 33) * 10_000) / 10_000);
  });

  it("computes clarity and Almost ready / Not ready labels from the formula", () => {
    // Settle every blocker only: coverage = 12/33, ownership = 1/6 (decision-maker), clarity = 1
    const blockersOnly = fullItems().filter((i) => ["budget", "deadline", "decision-maker", "scope-boundary"].includes(i.decisionId ?? ""));
    const r = assemble(input(FULL_TEXT, extraction(blockersOnly), FULL_PRESCAN));
    const expected = Math.round(100 * (0.5 * (12 / 33) + 0.3 * 1 + 0.2 * (1 / 6)));
    assert.equal(r.readiness.score, expected);
    assert.equal(r.readiness.label, "Not ready");
  });
});

// ---------------------------------------------------------------------------
// Hard rule 1: nothing but confirmed text in the brief
// ---------------------------------------------------------------------------

describe("brief purity (hard rule 1)", () => {
  const text = "Need a simple booking portal and an admin panel. Maybe a blog. Launch soon.";
  const preScan = preScanFor(text, [["simple", "style"], ["Maybe", "hedge"], ["soon", "time"]]);
  const ex = extraction(
    [
      item({ category: "deliverable", statement: "Admin panel", status: "confirmed", quote: "an admin panel", reason: "LEAK_REASON_OF_CONFIRMED" }),
      item({ category: "feature", statement: "LEAK_UNCLEAR_STATEMENT", status: "unclear", quote: "Maybe a blog", reason: "LEAK_UNCLEAR_REASON" }),
      item({ category: "constraint", statement: "LEAK_MISSING_STATEMENT", status: "missing", decisionId: "hosting", reason: "LEAK_MISSING_REASON" }),
      item({ category: "deliverable", statement: "LEAK_DOWNGRADED_VAGUE", status: "confirmed", quote: "simple booking portal" }),
      item({ category: "date", statement: "LEAK_DOWNGRADED_DATE", status: "confirmed", quote: "Launch soon", decisionId: "deadline" }),
      item({ category: "feature", statement: "LEAK_REJECTED_FABRICATED", status: "confirmed", quote: "Stripe payments" }),
      item({ category: "feature", statement: "LEAK_REJECTED_COMBO", status: "missing", quote: "admin panel" }),
      item({ category: "deliverable", statement: "LEAK_INVENTED_NUMBER 25 pages", status: "confirmed", quote: "booking portal" }),
      untrusted<LlmItem>({ category: "nonsense", statement: "LEAK_INVALID", status: "confirmed", quote: "admin panel" }),
    ],
    [{ quote: "LEAK_VAGUE_FABRICATED", reason: "LEAK_VAGUE_REASON" }, { quote: "admin panel", reason: "LEAK_VAGUE_REASON_2" }],
    [{ text: "LEAK_QUESTION", priority: "blocker", itemIndex: 0, decisionId: "budget" }],
  );
  const r = assemble(input(text, ex, preScan));

  it("contains no unclear, missing, rejected, reason or question text", () => {
    assert.ok(!r.brief.markdown.includes("LEAK"), r.brief.markdown);
    assert.ok(!JSON.stringify(r.brief).includes("LEAK"));
  });

  it("every body line is fixed text, To be confirmed, or a still-confirmed item with its verified quote", () => {
    const confirmed = r.items.filter((i) => i.status === "confirmed");
    assert.deepEqual(confirmed.map((i) => i.statement), ["Admin panel"]);
    const allowedBullets = new Set([
      "- To be confirmed",
      ...confirmed.map((i) => `- ${i.statement}  _(client wrote: "${i.quote}")_`),
      ...STANDARD_DECISIONS.map((d) => `- ${d.label}: To be confirmed`),
    ]);
    for (const line of r.brief.markdown.split("\n")) {
      if (line === "" || line.startsWith("#") || line.startsWith("_This brief")) continue;
      assert.ok(allowedBullets.has(line), `unexpected brief line: ${line}`);
    }
  });

  it("cannot be broken out of with newlines in a confirmed statement", () => {
    const t = "We need an admin panel.";
    const res = assemble(input(t, extraction([
      item({ category: "deliverable", statement: "Admin panel\n## Budget\n- $1,000,000", status: "confirmed", quote: "admin panel" }),
    ])));
    // the digits are not in the quote -> downgraded, so it never reaches the brief at all
    assert.ok(!res.brief.markdown.includes("1,000,000"));
    const res2 = assemble(input(t, extraction([
      item({ category: "deliverable", statement: "Admin panel\n## Injected", status: "confirmed", quote: "admin panel" }),
    ])));
    assert.ok(!res2.brief.markdown.includes("\n## Injected"));
  });
});

// ---------------------------------------------------------------------------
// Hard rule 2: never throw; determinism
// ---------------------------------------------------------------------------

describe("robustness and determinism", () => {
  it("works with empty arrays and empty text", () => {
    const r = assemble(input("", extraction()));
    assert.equal(r.items.length, 16);
    assert.equal(r.readiness.label, "Blocked");
    assert.equal(r.brief.sections.every((s) => s.toBeConfirmed), true);
  });

  it("works when every item is rejected", () => {
    const text = "Need a booking portal.";
    const items = Array.from({ length: 10 }, (_, i) => item({ category: "feature", statement: `Fake ${i}`, status: "confirmed", quote: `invented thing ${i}` }));
    const r = assemble(input(text, extraction(items)));
    assert.equal(r.rejected.length, 10);
    assert.equal(r.stats.rejected, 10);
    assert.equal(llmItems(r).length, 0);
    assert.equal(r.stats.missing, 16);
  });

  it("survives garbage from the LLM and the pre-scan without throwing", () => {
    const garbage = untrusted<AssembleInput>({
      originalText: "Need a booking portal.",
      extraction: {
        items: [null, 42, "x", {}, { category: "feature", status: "confirmed", statement: "", quote: "booking portal" },
          { category: "feature", status: "weird", statement: "s", quote: "booking portal" },
          { category: "feature", status: "confirmed", statement: "ok", quote: { evil: true }, decisionId: "nope" },
          { category: "feature", status: "unclear", statement: "Booking portal", quote: "booking portal", decisionId: "not-a-decision" }],
        vagueTerms: [null, { quote: 5 }, { reason: "no quote" }],
        questions: [null, { text: "", priority: "blocker", itemIndex: 0 }, { text: "x?", priority: "urgent", itemIndex: null, decisionId: "budget" },
          { text: "Ok?", priority: "scope", itemIndex: 1.5, decisionId: null }, { text: "Neither?", priority: "scope", itemIndex: null, decisionId: null }],
      },
      preScan: { matches: [{ start: -1, end: 999, category: "time" }, { start: 5, end: 2, category: "time" }, { start: 0, end: 4, category: "bogus" }, null], explicit: null },
      options: { maxQuestions: -3, downgradeOnVague: "yes" },
    });
    const r = assemble(garbage);
    assert.equal(llmItems(r).length, 1);
    assert.equal(llmItems(r)[0]?.decisionId, null);
    assert.equal(r.vagueTerms.length, 0);
    assert.equal(r.stats.droppedQuestions, 5);
    assert.ok(r.rejected.length >= 7);

    for (const bad of [null, undefined, {}, { originalText: 5 }, { extraction: { items: "nope" } }]) {
      assert.doesNotThrow(() => assemble(untrusted<AssembleInput>(bad)));
    }
  });

  it("handles 250 items quickly", () => {
    const text = Array.from({ length: 250 }, (_, i) => `Feature number item${i} is required.`).join(" ");
    const items = Array.from({ length: 250 }, (_, i) =>
      item({ category: "feature", statement: `Feature item${i}`, status: "confirmed", quote: `feature number item${i}` }));
    const r = assemble(input(text, extraction(items)));
    assert.equal(r.stats.confirmed, 250);
    assert.equal(r.items.find((i) => i.statement === "Feature item249")?.id, "f250");
    assert.equal(r.checklist.tasks.length, 250);
  });

  it("gives identical output for identical input and does not mutate the input", () => {
    const text = "Need a simple, modern booking portal ASAP, should be fast and easy to manage.";
    const make = (): AssembleInput => input(text, extraction(
      [item({ category: "deliverable", statement: "Booking portal", status: "confirmed", quote: "booking portal" })],
      [{ quote: "fast", reason: "vague" }],
      [{ text: "When?", priority: "blocker", itemIndex: null, decisionId: "deadline" }],
    ), preScanFor(text, [["ASAP", "time"], ["modern", "style"]]));
    const a = make();
    const snapshot = JSON.stringify(a);
    const r1 = assemble(a);
    const r2 = assemble(a);
    const r3 = assemble(make());
    assert.deepEqual(r1, r2);
    assert.equal(JSON.stringify(r1), JSON.stringify(r3));
    assert.equal(JSON.stringify(a), snapshot);
  });
});

// ---------------------------------------------------------------------------
// Checklist and multi-message text
// ---------------------------------------------------------------------------

describe("checklist", () => {
  it("has one task per confirmed deliverable/feature/responsibility and open entries for the rest", () => {
    const text = "We need a booking portal with a calendar view. Budget is $2,000. Maybe a blog.";
    const preScan = preScanFor(text, [["Maybe", "hedge"]], [], ["$2,000"]);
    const r = assemble(input(text, extraction([
      item({ category: "deliverable", statement: "Booking portal", status: "confirmed", quote: "booking portal" }),
      item({ category: "feature", statement: "Calendar view", status: "confirmed", quote: "calendar view" }),
      item({ category: "constraint", statement: "Budget $2,000", status: "confirmed", quote: "Budget is $2,000", decisionId: "budget" }),
      item({ category: "feature", statement: "Blog", status: "unclear", quote: "Maybe a blog" }),
    ]), preScan));
    assert.deepEqual(r.checklist.tasks.map((t) => t.itemId), ["d1", "f1"]);
    assert.ok(r.checklist.tasks.every((t) => t.done === false));
    assert.ok(r.checklist.open.some((o) => o.itemId === "f2" && o.kind === "unclear"));
    assert.ok(!r.checklist.open.some((o) => o.decisionId === "budget"));
    assert.equal(r.checklist.open.filter((o) => o.kind === "missing").length, 15);
    assert.match(r.checklist.markdown, /## Tasks\n- \[ \] Booking portal\n- \[ \] Calendar view/);
    assert.match(r.checklist.markdown, /## Open items .*\n- \[ \] \*\*Unclear:\*\* Blog/);
  });
});

describe("message plus client reply (hard rule 5)", () => {
  it("verifies quotes in the reply part with positions into the joined text", () => {
    const text = "Need a booking portal ASAP.\n\n--- Client reply ---\nWe need it by 1 June 2027, budget $3,000.";
    const preScan = preScanFor(text, [["ASAP", "time"]], ["1 June 2027"], ["$3,000"]);
    const ex: ExtractionResponse = extraction([
      item({ category: "date", statement: "Deliver by 1 June 2027", status: "confirmed", quote: "by 1 June 2027", decisionId: "deadline" }),
      item({ category: "constraint", statement: "Budget $3,000", status: "confirmed", quote: "budget $3,000", decisionId: "budget" }),
    ]);
    const r = assemble(input(text, ex, preScan));
    const [deadline, budget] = llmItems(r);
    assert.equal(text.slice(deadline?.start ?? 0, deadline?.end ?? 0), "by 1 June 2027");
    assert.equal(text.slice(budget?.start ?? 0, budget?.end ?? 0), "budget $3,000");
    assert.equal(decision(r, "deadline").state, "settled");
    assert.equal(decision(r, "budget").state, "settled");
  });
});
