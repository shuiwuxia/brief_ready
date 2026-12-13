import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildMarks, clipSegments, segment, firstSegmentIndex } from "../lib/highlight";
import { briefMarkdown, questionsForEmail, questionsForSlack, safeFileName } from "../lib/format";
import { computeAudit, fullText, itemKey, makeTitle, orphanedEdits, questionKey, threadParts, type Session } from "../lib/session";
import { downgradeText, readinessText, summaryText } from "../lib/labels";
import { SAMPLES } from "../lib/samples";
import { preScan } from "../prescan";
import { MAX_INPUT_CHARS } from "../prescan";

const TEXT = "Need a simple, modern booking portal ASAP, should be fast and easy to manage.";

function session(over: Partial<Session> = {}): Session {
  const base: Session = {
    version: 1, id: "s1", title: "t", createdAt: 0, updatedAt: 0, message: TEXT, replies: [], maskPII: true,
    mode: "ok", notice: null, hidden: { emails: 0, phones: 0 },
    extraction: {
      items: [
        { category: "deliverable", statement: "Booking portal", status: "confirmed", quote: "booking portal", reason: "", decisionId: null },
        { category: "date", statement: "Wants it urgently", status: "confirmed", quote: "ASAP", reason: "", decisionId: "deadline" },
      ],
      vagueTerms: [{ quote: "easy to manage", reason: "Vague." }],
      questions: [{ text: "When do you need it live?", priority: "blocker", itemIndex: 1, decisionId: "deadline" }],
    },
    preScan: preScan(TEXT), confirmations: [], briefEdits: {}, checklistDone: {}, excludedQuestions: [],
  };
  return { ...base, ...over };
}

describe("session", () => {
  it("joins replies with a dated divider and rebuilds a consistent audit", () => {
    const s = session({ replies: [{ label: "6 Dec", text: "Budget is $5,000." }] });
    assert.equal(fullText(s), `${TEXT}\n\n--- Client reply (6 Dec) ---\nBudget is $5,000.`);
    const a = computeAudit(session());
    assert.equal(a.items.find((i) => i.quote === "ASAP")?.status, "unclear");
    assert.equal(itemKey(a.items[0]!), "quote:deliverable:booking portal");
    assert.equal(questionKey("When do you need it, live?!"), "when do you need it live");
    assert.equal(makeTitle("Hi there,\n\nWe're a small clinic and we need a booking portal."), "We're a small clinic and we need a booking portal.");
    assert.equal(makeTitle("Hello team, need a portfolio site"), "need a portfolio site");
    assert.equal(makeTitle("Hi"), "Hi");
  });

  it("counts edits whose point disappeared after a re-run", () => {
    const s = session({ briefEdits: { "quote:deliverable:booking portal": "x", "quote:feature:gone": "y" } });
    assert.equal(orphanedEdits(s, computeAudit(s)), 1);
  });
});

describe("conversation thread", () => {
  it("places each bubble on the right slice of the full text, skipping dividers", () => {
    const s = session({ replies: [{ label: "6 Dec", text: "Budget is $5,000." }, { label: "7 Dec", text: "Launch 1 May 2027." }] });
    const text = fullText(s);
    const parts = threadParts(s);
    assert.deepEqual(parts.map((p) => text.slice(p.start, p.end)), [TEXT, "Budget is $5,000.", "Launch 1 May 2027."]);
    assert.deepEqual(parts.map((p) => p.label), ["First message", "Reply, 6 Dec", "Reply, 7 Dec"]);
  });

  it("clips highlight pieces to a bubble without losing or moving text", () => {
    const audit = computeAudit(session());
    const segs = segment(TEXT, buildMarks(audit));
    const left = clipSegments(segs, 0, 30);
    const right = clipSegments(segs, 30, TEXT.length);
    assert.equal(left.map((x) => x.text).join("") + right.map((x) => x.text).join(""), TEXT);
    assert.ok(left.every((x) => TEXT.slice(x.start, x.end) === x.text));
  });
});

describe("highlights", () => {
  it("cuts the text so every mark sits on the client's exact words; items win over vague terms", () => {
    const audit = computeAudit(session());
    const segs = segment(TEXT, buildMarks(audit));
    assert.equal(segs.map((s) => s.text).join(""), TEXT);
    const portal = segs.find((s) => s.text === "booking portal");
    assert.equal(portal?.top?.tone, "confirmed");
    const asap = segs.find((s) => s.text === "ASAP");
    assert.equal(asap?.top?.tone, "unclear", "the downgraded item beats the vague mark");
    assert.ok(asap!.marks.some((m) => m.tone === "vague"));
    assert.ok(firstSegmentIndex(segs, "vague:0") >= 0);
  });

  it("ignores out-of-range marks", () => {
    const segs = segment("abc", [{ key: "x", start: 2, end: 9, tone: "vague", ref: { type: "vague", index: 0 } }]);
    assert.deepEqual(segs.map((s) => s.text), ["abc"]);
  });
});

describe("copy formats", () => {
  const qs = [
    { id: "q1", text: "What is your budget?", priority: "blocker" as const, itemId: null, decisionId: "budget" as const },
    { id: "q2", text: "Any brand colours?", priority: "detail" as const, itemId: null, decisionId: null },
  ];
  it("email and Slack texts number every question", () => {
    assert.match(questionsForEmail(qs), /^Hi,\n\n.*\n\n1\. What is your budget\?\n2\. Any brand colours\?\n/s);
    assert.match(questionsForSlack(qs), /1\. What is your budget\?\n\nAnd if you know already:\n2\. Any brand colours\?/);
    assert.equal(questionsForEmail([]), "");
  });

  it("brief Markdown applies edits and ticks and never adds unconfirmed text", () => {
    const s = session();
    const audit = computeAudit(s);
    const md = briefMarkdown(audit, { "quote:deliverable:booking portal": "Patient booking portal" }, { "quote:deliverable:booking portal": true });
    assert.match(md, /## Deliverables\n- Patient booking portal {2}_\(client wrote: "booking portal"\)_/);
    assert.match(md, /## Dates\n- To be confirmed/);
    assert.match(md, /## Checklist\n- \[x\] Patient booking portal/);
    assert.ok(!md.includes("Wants it urgently"));
    assert.equal(safeFileName("Brief: clinic / portal?"), "Brief clinic portal.md");
  });
});

describe("labels", () => {
  it("summary names the open must-knows in plain words", () => {
    const r = { score: 30, label: "Blocked" as const, breakdown: { coverage: 0, clarity: 0, ownership: 0 }, unresolvedBlockers: ["decision-maker", "scope-boundary"] as ("decision-maker" | "scope-boundary")[] };
    assert.deepEqual(summaryText(r), { title: "Not ready to quote", sentence: "2 things to ask before quoting: sign-off and scope.", tone: "red" });
    assert.equal(summaryText({ ...r, label: "Almost ready", unresolvedBlockers: [] }).title, "Almost ready to quote");
  });

  it("speak plainly", () => {
    assert.equal(downgradeText('Contains the vague term "ASAP"'), 'Uses vague wording: "ASAP".');
    assert.match(downgradeText('"by Friday" is a relative date, not a calendar date') ?? "", /depends on when/);
    const r = readinessText({ score: 20, label: "Blocked", breakdown: { coverage: 0, clarity: 0, ownership: 0 }, unresolvedBlockers: ["budget", "deadline"] });
    assert.deepEqual(r, { title: "Not ready to quote", detail: "2 key details are still open.", tone: "red" });
  });
});

describe("samples", () => {
  it("are valid input for Stage 1", () => {
    for (const s of SAMPLES) {
      assert.ok(s.text.length < MAX_INPUT_CHARS);
      assert.doesNotThrow(() => preScan(s.text));
    }
  });
});
