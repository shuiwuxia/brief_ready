import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LIMITS, getExtractionJsonSchema, parseExtraction } from "../schemas";
import { GOOD_ANSWER, json, mutate } from "./fakes";

function errorsOf(raw: unknown): string[] {
  const r = parseExtraction(raw);
  assert.equal(r.ok, false, "expected parse to fail");
  return r.ok ? [] : r.errors;
}

describe("parseExtraction: accepts", () => {
  it("a valid object and a valid JSON string", () => {
    assert.equal(parseExtraction(GOOD_ANSWER).ok, true);
    assert.equal(parseExtraction(json(GOOD_ANSWER)).ok, true);
  });

  it("JSON wrapped in ```json fences, with a BOM, or surrounded by whitespace", () => {
    assert.equal(parseExtraction("```json\n" + json(GOOD_ANSWER) + "\n```").ok, true);
    assert.equal(parseExtraction("```JSON " + json(GOOD_ANSWER) + "```").ok, true);
    assert.equal(parseExtraction("﻿  \n" + json(GOOD_ANSWER) + "\n ").ok, true);
  });

  it("empty arrays", () => {
    assert.equal(parseExtraction({ items: [], vagueTerms: [], questions: [] }).ok, true);
  });

  it("trims strings (Stage 3 still verifies the trimmed quote)", () => {
    const r = parseExtraction(mutate((a) => { a.items[0]!.quote = "  booking portal  "; }));
    assert.ok(r.ok && r.data.items[0]?.quote === "booking portal");
  });
});

describe("parseExtraction: rejects with readable errors", () => {
  it("non-JSON, prose around JSON, and oversized output", () => {
    assert.deepEqual(errorsOf("not json"), ["Model output is not valid JSON"]);
    assert.deepEqual(errorsOf("Here you go: " + json(GOOD_ANSWER)), ["Model output is not valid JSON"]);
    assert.deepEqual(errorsOf("x".repeat(LIMITS.maxRawChars + 1)), ["Model output is too long"]);
  });

  it("wrong root shapes", () => {
    for (const bad of [null, 42, [], "null", "[]", {}, { items: [] }]) {
      assert.ok(errorsOf(bad).length > 0, `should reject ${JSON.stringify(bad)}`);
    }
  });

  it("a missing item with a quote, and a confirmed item without one", () => {
    const e1 = errorsOf(mutate((a) => { a.items[0] = { ...a.items[0]!, status: "missing", quote: "booking portal", reason: "Not stated." }; }));
    assert.ok(e1.some((e) => e.startsWith("items.0.quote") && e.includes("quote = null")));
    const e2 = errorsOf(mutate((a) => { a.items[0]!.quote = null; }));
    assert.ok(e2.some((e) => e.startsWith("items.0.quote")));
    const e3 = errorsOf(mutate((a) => { a.items[0]!.quote = "  ab "; }));
    assert.ok(e3.some((e) => e.startsWith("items.0.quote")), "trimmed 2-char quote is rejected");
  });

  it("unclear/missing items without a reason", () => {
    const e = errorsOf(mutate((a) => { a.items[1]!.reason = "vague".slice(0, 3); }));
    assert.ok(e.some((x) => x.startsWith("items.1.reason")));
  });

  it("unknown enums, extra fields stay harmless, wrong types fail", () => {
    assert.ok(errorsOf(mutate((a) => { (a.items[0] as Record<string, unknown>).category = "epic"; })).length > 0);
    assert.ok(errorsOf(mutate((a) => { (a.items[0] as Record<string, unknown>).decisionId = "timeline"; })).length > 0);
    assert.ok(errorsOf(mutate((a) => { (a.questions[0] as Record<string, unknown>).priority = "urgent"; })).length > 0);
    assert.ok(errorsOf(mutate((a) => { (a.questions[0] as Record<string, unknown>).itemIndex = "1"; })).length > 0);
    assert.ok(errorsOf(mutate((a) => { a.questions[0]!.itemIndex = 1.5; })).length > 0);
    assert.ok(errorsOf(mutate((a) => { a.questions[0]!.itemIndex = -1; })).length > 0);
  });

  it("questions that link to nothing or to a non-existent item", () => {
    const e1 = errorsOf(mutate((a) => { a.questions[0] = { ...a.questions[0]!, itemIndex: null, decisionId: null }; }));
    assert.ok(e1.some((e) => e.includes("must link")));
    const e2 = errorsOf(mutate((a) => { a.questions[0]!.itemIndex = 4; }));
    assert.ok(e2.some((e) => e.includes("itemIndex 4 does not exist")));
  });

  it("control characters, too-long fields and too many entries", () => {
    assert.ok(errorsOf(mutate((a) => { a.items[0]!.statement = "Booking\u0000portal"; })).length > 0);
    assert.ok(errorsOf(mutate((a) => { a.items[0]!.statement = "x".repeat(201); })).length > 0);
    const many = mutate((a) => { a.vagueTerms = Array.from({ length: LIMITS.vagueTerms + 1 }, () => ({ quote: "simple", reason: "Too vague." })); });
    assert.ok(errorsOf(many).length > 0);
  });

  it("caps the error list at 10 so retry prompts stay small", () => {
    const bad = { items: Array.from({ length: 30 }, () => ({ category: "x" })), vagueTerms: [], questions: [] };
    assert.equal(errorsOf(bad).length, 10);
  });
});

describe("JSON schema sent to providers", () => {
  const schema = getExtractionJsonSchema();

  function walk(node: unknown, visit: (obj: Record<string, unknown>, path: string) => void, path = "$"): void {
    if (Array.isArray(node)) node.forEach((n, i) => walk(n, visit, `${path}[${i}]`));
    else if (node && typeof node === "object") {
      const obj = node as Record<string, unknown>;
      visit(obj, path);
      for (const [k, v] of Object.entries(obj)) walk(v, visit, `${path}.${k}`);
    }
  }

  it("meets OpenAI strict mode: every object lists all keys as required and forbids extras", () => {
    walk(schema, (obj, path) => {
      if (obj.type !== "object") return;
      const props = Object.keys((obj.properties ?? {}) as object);
      assert.equal(obj.additionalProperties, false, `${path} must set additionalProperties: false`);
      assert.deepEqual([...((obj.required ?? []) as string[])].sort(), [...props].sort(), `${path} must require every key`);
    });
  });

  it("contains no keywords that providers reject", () => {
    const banned = ["minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum", "pattern", "format", "$schema"];
    walk(schema, (obj, path) => {
      for (const k of banned) assert.ok(!(k in obj), `${path} still has ${k}`);
    });
  });
});
