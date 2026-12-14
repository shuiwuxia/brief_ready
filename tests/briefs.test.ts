import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { getDb, setDbForTests, type Db } from "../server/db";
import { resetRateLimitMemory } from "../server/rateLimit";
import { COOKIE, createSessionValue } from "../server/session";
import { handleClearBriefs, handleListBriefs, handleSaveBrief, MAX_BRIEFS, validBrief } from "../server/briefsApi";
import { mergeSessions } from "../lib/storage";
import type { Session } from "../lib/session";

function pglite(): Db {
  const p = new PGlite();
  return { query: async (sql, params) => ({ rows: (await p.query(sql, params as never[])).rows as Record<string, unknown>[] }) };
}
beforeEach(async () => { setDbForTests(pglite()); await getDb(); resetRateLimitMemory(); });

const cookieFor = (kind: "google" | "demo", email?: string) =>
  `${COOKIE}=${createSessionValue({ kind, name: "Test", email }, 3600)}`;
const ANA = cookieFor("google", "ana@example.com");
const BOB = cookieFor("google", "bob@example.com");

const brief = (id: string, updatedAt: number, message = "Hello"): Session =>
  ({ version: 1, id, title: "t", createdAt: 1, updatedAt, message, replies: [], maskPII: true, mode: "ok", notice: null,
    hidden: { emails: 0, phones: 0 }, extraction: null, preScan: {} as never, confirmations: [], briefEdits: {}, checklistDone: {}, excludedQuestions: [] });

const put = (cookie: string | null, body: unknown) =>
  new Request("http://x/api/briefs", { method: "PUT", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) } });
const list = (cookie: string | null) => new Request("http://x/api/briefs", { headers: cookie ? { cookie } : {} });
const del = (cookie: string | null) => new Request("http://x/api/briefs", { method: "DELETE", headers: cookie ? { cookie } : {} });
const ids = async (cookie: string) => ((await (await handleListBriefs(list(cookie))).json()) as { sessions: Session[] }).sessions.map((s) => s.id);

describe("saved briefs on the account", () => {
  test("only Google users can use it", async () => {
    for (const c of [null, cookieFor("demo"), `${COOKIE}=forged.value`]) {
      assert.equal((await handleListBriefs(list(c))).status, 401);
      assert.equal((await handleSaveBrief(put(c, { session: brief("a", 1) }))).status, 401);
      assert.equal((await handleClearBriefs(del(c))).status, 401);
    }
  });

  test("a saved brief comes back on another device, newest first", async () => {
    assert.equal((await handleSaveBrief(put(ANA, { session: brief("one", 100) }))).status, 200);
    assert.equal((await handleSaveBrief(put(ANA, { session: brief("two", 200) }))).status, 200);
    assert.deepEqual(await ids(ANA), ["two", "one"]);
  });

  test("people never see each other's briefs", async () => {
    await handleSaveBrief(put(ANA, { session: brief("mine", 1) }));
    assert.deepEqual(await ids(BOB), []);
    await handleSaveBrief(put(BOB, { session: brief("mine", 5, "Bob's") }));
    const a = (await (await handleListBriefs(list(ANA))).json()) as { sessions: Session[] };
    assert.equal(a.sessions[0]?.message, "Hello");
  });

  test("saving the same brief twice keeps one copy, and an older copy never wins", async () => {
    await handleSaveBrief(put(ANA, { session: brief("x", 500, "newer") }));
    await handleSaveBrief(put(ANA, { session: brief("x", 500, "newer") }));
    await handleSaveBrief(put(ANA, { session: brief("x", 100, "older") }));
    const r = (await (await handleListBriefs(list(ANA))).json()) as { sessions: Session[] };
    assert.equal(r.sessions.length, 1);
    assert.equal(r.sessions[0]?.message, "newer");
  });

  test("keeps only the newest 20", async () => {
    for (let i = 1; i <= MAX_BRIEFS + 3; i++) await handleSaveBrief(put(ANA, { session: brief(`b${i}`, i) }));
    const got = await ids(ANA);
    assert.equal(got.length, MAX_BRIEFS);
    assert.equal(got[0], `b${MAX_BRIEFS + 3}`);
    assert.ok(!got.includes("b1"));
  });

  test("rejects bad input and oversized briefs", async () => {
    assert.equal((await handleSaveBrief(put(ANA, "not json"))).status, 400);
    assert.equal((await handleSaveBrief(put(ANA, {}))).status, 400);
    assert.equal((await handleSaveBrief(put(ANA, { session: { ...brief("a", 1), id: "bad id!" } }))).status, 400);
    assert.equal((await handleSaveBrief(put(ANA, { session: brief("big", 1, "x".repeat(59_000)) }))).status, 200);
    const huge = { ...brief("huge", 1), extraction: { pad: "y".repeat(310_000) } };
    assert.equal((await handleSaveBrief(put(ANA, { session: huge }))).status, 413);
    assert.deepEqual((await ids(ANA)).includes("huge"), false);
  });

  test("clear removes only your own briefs", async () => {
    await handleSaveBrief(put(ANA, { session: brief("a", 1) }));
    await handleSaveBrief(put(BOB, { session: brief("b", 1) }));
    assert.equal((await handleClearBriefs(del(ANA))).status, 200);
    assert.deepEqual(await ids(ANA), []);
    assert.deepEqual(await ids(BOB), ["b"]);
  });

  test("without a database it says so instead of failing", async () => {
    setDbForTests(null);
    const r = await handleListBriefs(list(ANA));
    assert.equal(r.status, 503);
    assert.equal(((await r.json()) as { code: string }).code, "no-db");
  });

  test("a database error is a friendly 503", async () => {
    setDbForTests({ query: async () => { throw new Error("boom"); } });
    const r = await handleSaveBrief(put(ANA, { session: brief("a", 1) }));
    assert.equal(r.status, 503);
  });

  test("validBrief and the browser merge", () => {
    assert.equal(validBrief(brief("a", 1)), true);
    assert.equal(validBrief({ version: 2 }), false);
    assert.equal(validBrief(null), false);
    const merged = mergeSessions([brief("a", 5, "remote"), brief("b", 9)]);
    assert.deepEqual(merged.map((s) => s.id), ["b", "a"]);
    assert.equal(merged[1]?.message, "remote");
  });
});
