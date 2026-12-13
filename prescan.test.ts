import { test } from "node:test";
import assert from "node:assert/strict";
import { preScan, toSegments } from "./prescan";

const SAMPLE = "Need a simple, modern booking portal ASAP, should be fast and easy to manage.";
const terms = (t: string) => preScan(t).matches.map((m) => m.term.toLowerCase());

test("finds the classic vague terms in the sample request", () => {
  const found = terms(SAMPLE);
  for (const t of ["simple", "modern", "asap", "fast", "easy to manage"]) assert.ok(found.includes(t), `missing ${t}`);
});

test("positions point at the exact text in the original", () => {
  const text = "   Hello.\n\nNeed it ASAP please";
  const [m] = preScan(text).matches;
  assert.equal(text.slice(m.start, m.end), m.term);
  assert.equal(m.term, "ASAP");
});

test("matches whole words only", () => {
  assert.deepEqual(terms("The simplest fastidious plan"), []);
});

test("longest phrase wins, no double counting", () => {
  const m = preScan("It must be easy to manage").matches;
  assert.equal(m.length, 1);
  assert.equal(m[0].term, "easy to manage");
});

test("handles hyphen and space variants, any case", () => {
  assert.ok(terms("a USER FRIENDLY app").includes("user friendly"));
  assert.ok(terms("a user-friendly app").includes("user-friendly"));
});

test("catches 'like <Product> but' references and etc.", () => {
  const t = terms("An app like Uber but for pets, with chat, payments, etc.");
  assert.ok(t.includes("like uber but"));
  assert.ok(t.includes("etc."));
});

test("detects explicit dates and money (including INR)", () => {
  const r = preScan("Launch by 15 March 2026 with a budget of ₹5 lakh.");
  assert.equal(r.summary.hasDate, true);
  assert.equal(r.summary.hasMoney, true);
  assert.equal(r.explicit.dates[0].text, "15 March 2026");
  assert.match(r.explicit.money[0].text, /₹5 lakh/);
});

test("reports no date or money when none given", () => {
  const r = preScan(SAMPLE);
  assert.equal(r.summary.hasDate, false);
  assert.equal(r.summary.hasMoney, false);
});

test("segments rebuild the original text exactly", () => {
  const segs = toSegments(SAMPLE, preScan(SAMPLE).matches);
  assert.equal(segs.map((s) => s.text).join(""), SAMPLE);
  assert.ok(segs.some((s) => s.match));
});

test("empty and oversize input", () => {
  assert.equal(preScan("").summary.total, 0);
  assert.throws(() => preScan("a".repeat(20001)), RangeError);
});
