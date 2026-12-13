import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { geminiClient, openAiClient } from "../providers";
import { jsonResponse, mockFetch } from "./fakes";

const args = { system: "s", user: "u", jsonSchema: { type: "object" } };
const geminiOk = (text: string) => jsonResponse({ candidates: [{ content: { parts: [{ text }] } }] });
let restore: () => void = () => {};
afterEach(() => restore());

describe("providers: retries on rate limits and outages", () => {
  it("retries a 429 then succeeds", async () => {
    let n = 0;
    const m = mockFetch(() => (++n === 1 ? jsonResponse({ error: "slow down" }, 429) : geminiOk('{"ok":1}')));
    restore = m.restore;
    const out = await geminiClient({ apiKey: "k", model: "m", retryBaseMs: 1 }).complete(args);
    assert.equal(out, '{"ok":1}');
    assert.equal(m.requests.length, 2);
  });

  it("retries 503 and network errors, then gives a readable error", async () => {
    let n = 0;
    const m = mockFetch(() => { n++; if (n === 1) throw new TypeError("fetch failed"); return jsonResponse({}, 503); });
    restore = m.restore;
    await assert.rejects(geminiClient({ apiKey: "k", model: "m", retryBaseMs: 1 }).complete(args), /Gemini request failed \(503\)/);
    assert.equal(m.requests.length, 3, "1 try + 2 retries");
  });

  it("honours Retry-After (capped) before retrying", async () => {
    let n = 0;
    const m = mockFetch(() => (++n === 1
      ? new Response("{}", { status: 429, headers: { "retry-after": "0.05" } })
      : jsonResponse({ choices: [{ message: { content: "{}" } }] })));
    restore = m.restore;
    const t0 = performance.now();
    await openAiClient({ apiKey: "k", model: "m", retryBaseMs: 1 }).complete(args);
    assert.ok(performance.now() - t0 >= 40);
  });

  it("does not retry a 400 or 401 (our bug or a bad key)", async () => {
    const m = mockFetch(() => jsonResponse({ error: "bad request" }, 400));
    restore = m.restore;
    await assert.rejects(openAiClient({ apiKey: "k", model: "m", retryBaseMs: 1 }).complete(args), /\(400\)/);
    assert.equal(m.requests.length, 1);
  });

  it("maxRetries: 0 turns retries off", async () => {
    const m = mockFetch(() => jsonResponse({}, 429));
    restore = m.restore;
    await assert.rejects(geminiClient({ apiKey: "k", model: "m", maxRetries: 0 }).complete(args), /\(429\)/);
    assert.equal(m.requests.length, 1);
  });

  it("stops retrying when the caller aborts", async () => {
    const controller = new AbortController();
    const m = mockFetch(() => { controller.abort(); return jsonResponse({}, 503); });
    restore = m.restore;
    await assert.rejects(geminiClient({ apiKey: "k", model: "m", retryBaseMs: 50 }).complete({ ...args, signal: controller.signal }));
    assert.equal(m.requests.length, 1);
  });
});

describe("providers: response parsing", () => {
  it("Gemini ignores 'thought' parts from thinking models", async () => {
    const m = mockFetch(() => jsonResponse({ candidates: [{ content: { parts: [
      { text: "Let me think about the JSON...", thought: true }, { text: '{"a":' }, { text: "1}" },
    ] } }] }));
    restore = m.restore;
    assert.equal(await geminiClient({ apiKey: "k", model: "m" }).complete(args), '{"a":1}');
  });

  it("Gemini reports the finish reason when there is no text (e.g. MAX_TOKENS, SAFETY)", async () => {
    const m = mockFetch(() => jsonResponse({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [] } }] }));
    restore = m.restore;
    await assert.rejects(geminiClient({ apiKey: "k", model: "m" }).complete(args), /no content \(MAX_TOKENS\)/);
  });

  it("odd shapes give readable errors, not crashes", async () => {
    for (const body of [null, [], { candidates: "x" }, { candidates: [{ content: { parts: [{ text: 5 }] } }] }]) {
      const m = mockFetch(() => jsonResponse(body));
      await assert.rejects(geminiClient({ apiKey: "k", model: "m" }).complete(args), /no content/);
      m.restore();
    }
    const m = mockFetch(() => jsonResponse({ choices: [] }));
    restore = m.restore;
    await assert.rejects(openAiClient({ apiKey: "k", model: "m" }).complete(args), /no content/);
  });
});
