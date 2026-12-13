import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extract } from "../extract";
import { LIMITS } from "../schemas";
import { preScanFor } from "../stage3/tests/helpers";
import { GOOD_ANSWER, WORKED_TEXT, json, mutate, scriptedClient } from "./fakes";

const hints = preScanFor(WORKED_TEXT, [["ASAP", "time"]]);
const BAD_SCHEMA = json(mutate((a) => { a.items[0]!.quote = null; }));

describe("extract: happy path", () => {
  it("returns parsed data after one call and sends system prompt + JSON schema", async () => {
    const client = scriptedClient([json(GOOD_ANSWER)]);
    const r = await extract(WORKED_TEXT, hints, client);
    assert.equal(r.ok, true);
    assert.equal(r.attempts, 1);
    assert.equal(client.calls.length, 1);
    assert.ok(client.calls[0]!.system.includes("scope-auditing tool"));
    assert.equal(client.calls[0]!.jsonSchema.type, "object");
    assert.ok(client.calls[0]!.user.includes(WORKED_TEXT));
  });
});

describe("extract: retries", () => {
  it("retries once on invalid JSON and passes the errors back to the model", async () => {
    const client = scriptedClient(["I think the answer is...", json(GOOD_ANSWER)]);
    const r = await extract(WORKED_TEXT, hints, client);
    assert.equal(r.ok, true);
    assert.equal(r.attempts, 2);
    assert.ok(client.calls[1]!.user.includes("- Model output is not valid JSON"));
    assert.ok(!client.calls[0]!.user.includes("previous answer"));
  });

  it("retries on schema errors with the field path in the feedback", async () => {
    const client = scriptedClient([BAD_SCHEMA, json(GOOD_ANSWER)]);
    const r = await extract(WORKED_TEXT, hints, client);
    assert.equal(r.ok, true);
    assert.ok(client.calls[1]!.user.includes("- items.0.quote:"));
  });

  it("gives up after maxAttempts (default 2) and returns the last errors", async () => {
    const client = scriptedClient(["nope", BAD_SCHEMA, json(GOOD_ANSWER)]);
    const r = await extract(WORKED_TEXT, hints, client);
    assert.equal(r.ok, false);
    assert.equal(r.attempts, 2);
    assert.equal(client.calls.length, 2);
    assert.ok(!r.ok && r.errors.some((e) => e.startsWith("items.0.quote")));
  });

  it("clamps maxAttempts into 1..3", async () => {
    const c1 = scriptedClient(["nope"]);
    assert.equal((await extract(WORKED_TEXT, hints, c1, { maxAttempts: 0 })).attempts, 1);
    const c9 = scriptedClient(["nope"]);
    await extract(WORKED_TEXT, hints, c9, { maxAttempts: 9 });
    assert.equal(c9.calls.length, 3);
  });

  it("treats a non-number maxAttempts (NaN, from a bad env var) as the default", async () => {
    const client = scriptedClient([json(GOOD_ANSWER)]);
    const r = await extract(WORKED_TEXT, hints, client, { maxAttempts: Number("abc") });
    assert.equal(r.ok, true, `got ${JSON.stringify(r)}`);
    assert.equal(client.calls.length, 1);
  });
});

describe("extract: failures are reported, never thrown", () => {
  it("rejects empty and over-long input without calling the model", async () => {
    const client = scriptedClient([json(GOOD_ANSWER)]);
    for (const text of ["", "   \n ", "x".repeat(LIMITS.maxInputChars + 1)]) {
      const r = await extract(text, hints, client);
      assert.equal(r.ok, false);
      assert.equal(r.attempts, 0);
    }
    assert.equal(client.calls.length, 0);
  });

  it("does not retry on a provider/network error", async () => {
    const client = scriptedClient([new Error("OpenAI request failed (500)"), json(GOOD_ANSWER)]);
    const r = await extract(WORKED_TEXT, hints, client);
    assert.equal(r.ok, false);
    assert.equal(client.calls.length, 1);
    assert.ok(!r.ok && r.errors[0]!.includes("OpenAI request failed (500)"));
  });

  it("handles a client that throws a non-Error or returns a non-string", async () => {
    const throwsString = { complete: async () => { throw "boom"; } };
    const r1 = await extract(WORKED_TEXT, hints, throwsString);
    assert.ok(!r1.ok && r1.errors[0] === "Model call failed: unknown error");
    const returnsObject = { complete: async () => GOOD_ANSWER as unknown as string };
    const r2 = await extract(WORKED_TEXT, hints, returnsObject);
    assert.equal(r2.ok, true, "an already-parsed object is accepted by parseExtraction");
  });

  it("passes the abort signal through and reports an abort as a failure", async () => {
    const controller = new AbortController();
    const client = scriptedClient([({ signal }) => new Promise<string>((_, reject) => {
      signal?.addEventListener("abort", () => reject(new Error("aborted by user")));
    })]);
    const pending = extract(WORKED_TEXT, hints, client, { signal: controller.signal });
    controller.abort();
    const r = await pending;
    assert.equal(client.calls[0]!.signal, controller.signal);
    assert.ok(!r.ok && r.errors[0]!.includes("aborted by user"));
  });
});
