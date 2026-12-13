import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { verifyQuote } from "../verifyQuotes";
import { normalizeQuote, normalizeWithMap } from "../normalize";

function ok(text: string, quote: string) {
  const r = verifyQuote(text, quote);
  if (!r.ok) assert.fail(`expected "${quote}" to verify, got ${r.code}`);
  return r;
}

function code(text: string, quote: unknown): string {
  const r = verifyQuote(text, quote);
  return r.ok ? "OK" : r.code;
}

describe("quote verification: positive cases", () => {
  const text = "Hi! We need a booking portal for our salon.";

  it("verifies an exact quote and slice(start, end) returns it", () => {
    const r = ok(text, "booking portal");
    assert.equal(text.slice(r.start, r.end), "booking portal");
    assert.equal(r.passage, "booking portal");
    assert.equal(r.occurrences, 1);
  });

  it("verifies with different case and returns the ORIGINAL casing", () => {
    const r = ok(text, "BOOKING Portal");
    assert.equal(text.slice(r.start, r.end), "booking portal");
  });

  it("verifies across double spaces, tabs, NBSP and newlines", () => {
    const messy = "We need a booking  \t portal for\nour   salon.";
    const r = ok(messy, "booking portal for our salon");
    assert.equal(messy.slice(r.start, r.end), "booking  \t portal for\nour   salon");
  });

  it("verifies a quote that itself contains a newline", () => {
    const r = ok(text, "booking\nportal");
    assert.equal(text.slice(r.start, r.end), "booking portal");
  });

  it("treats curly quotes and straight quotes as equal (both directions)", () => {
    const curly = "Make it “pop” and it’s done";
    const r1 = ok(curly, "make it \"pop\" and it's done");
    assert.equal(curly.slice(r1.start, r1.end), curly);
    const straight = "Make it \"pop\" and it's done";
    const r2 = ok(straight, "Make it “pop” and it’s done");
    assert.equal(straight.slice(r2.start, r2.end), straight);
  });

  it("treats en/em dashes as hyphens", () => {
    const t = "Pages 3–5 — booking flow";
    const r = ok(t, "3-5 - booking");
    assert.equal(t.slice(r.start, r.end), "3–5 — booking");
  });

  it("ignores zero-width characters but keeps them inside the original slice", () => {
    const t = "a book​ing portal";
    const r = ok(t, "booking portal");
    assert.equal(t.slice(r.start, r.end), "book​ing portal");
  });

  it("keeps positions right when lower-casing changes length (İ) and with emoji", () => {
    const t = "İİİ 😀😀 booking portal";
    const r = ok(t, "booking portal");
    assert.equal(t.slice(r.start, r.end), "booking portal");
    const r2 = ok(t, "İİİ 😀😀");
    assert.equal(t.slice(r2.start, r2.end), "İİİ 😀😀");
  });

  it("matches NFC and NFD forms of the same text", () => {
    const decomposed = "Café menu page";
    const r = ok(decomposed, "café menu");
    assert.equal(decomposed.slice(r.start, r.end), "Café menu");
  });

  it("uses the first occurrence and counts all whole-word occurrences", () => {
    const t = "Portal one. Then a portal two. Portals are not counted. PORTAL three.";
    const r = ok(t, "portal");
    assert.equal(r.start, 0);
    assert.equal(r.occurrences, 3);
  });

  it("works on a message plus a client reply joined together", () => {
    const t = "Need a booking portal.\n\n--- Client reply ---\nBudget is $3,000.";
    const r = ok(t, "budget is $3,000");
    assert.equal(t.slice(r.start, r.end), "Budget is $3,000");
  });
});

describe("quote verification: rejections", () => {
  const text = "We need a simple booking portal ASAP.";

  it("rejects a made-up quote with QUOTE_NOT_FOUND", () => {
    assert.equal(code(text, "deadline is 1 March"), "QUOTE_NOT_FOUND");
  });

  it("does not verify 'port' inside 'portal'", () => {
    assert.equal(code(text, "port"), "QUOTE_PARTIAL_WORD");
    assert.equal(code(text, "ooking portal"), "QUOTE_PARTIAL_WORD");
  });

  it("rejects quotes shorter than 3 visible characters", () => {
    assert.equal(code(text, "We"), "QUOTE_TOO_SHORT");
    assert.equal(code(text, " a  "), "QUOTE_TOO_SHORT");
  });

  it("rejects null, empty and non-string quotes with QUOTE_MISSING", () => {
    assert.equal(code(text, null), "QUOTE_MISSING");
    assert.equal(code(text, "   "), "QUOTE_MISSING");
    assert.equal(code(text, 42), "QUOTE_MISSING");
  });

  it("does not strip punctuation (no fuzzy matching)", () => {
    assert.equal(code(text, "simple, booking portal"), "QUOTE_NOT_FOUND");
  });
});

describe("normaliser map", () => {
  it("has one start/end entry per normalised UTF-16 unit, all inside the original", () => {
    const t = "  A  B​ İ😀—x\n\n";
    const m = normalizeWithMap(t);
    assert.equal(m.starts.length, m.text.length);
    assert.equal(m.ends.length, m.text.length);
    for (let i = 0; i < m.text.length; i++) {
      assert.ok((m.starts[i] ?? -1) >= 0 && (m.ends[i] ?? 0) <= t.length && (m.starts[i] ?? 0) < (m.ends[i] ?? 0));
    }
    assert.equal(normalizeQuote("  Hello—  “World” "), "hello- \"world\"");
  });
});
