import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA_SQL } from "../server/schema";
import { dbStatus, getDb, setDbForTests, type Db } from "../server/db";
import { checkRate, resetRateLimitMemory } from "../server/rateLimit";
import { readJsonLimited, visitorKey } from "../server/http";
import { handleAuditRequest } from "../server/auditRequest";
import type { LlmClient } from "../extract";

function pglite(): Db {
  const p = new PGlite();
  return { query: async (sql, params) => ({ rows: (await p.query(sql, params as never[])).rows as Record<string, unknown>[] }) };
}
const noLlm = (): LlmClient => ({ complete: async () => { throw new Error("set LLM_PROVIDER"); } });
const req = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://x/api/audit", { method: "POST", body, headers: { "content-type": "application/json", ...headers } });

beforeEach(() => { setDbForTests(undefined); resetRateLimitMemory(); delete process.env.DATABASE_URL; });

describe("schema", () => {
  test("db/schema.sql matches the code", () => {
    assert.equal(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"), SCHEMA_SQL);
  });
  test("creates tables on a real Postgres and is safe to run twice", async () => {
    const db = pglite();
    setDbForTests(db);
    assert.ok(await getDb());
    await db.query("INSERT INTO answer_links (id, owner_hash, questions, expires_at) VALUES ('a','h','[]', now())");
    for (const s of SCHEMA_SQL.split(";\n\n")) await db.query(s.replace(/;\n$/, "")); // second run
    assert.equal((await db.query("SELECT count(*)::int AS n FROM answer_links")).rows[0].n, 1);
  });
});

describe("db status", () => {
  test("not configured without DATABASE_URL", async () => {
    assert.equal(await getDb(), null);
    assert.equal(await dbStatus(), "not-configured");
  });
  test("connected with a database", async () => {
    setDbForTests(pglite());
    assert.equal(await dbStatus(), "connected");
  });
  test("reports error instead of throwing when the database fails", async () => {
    setDbForTests({ query: async () => { throw new Error("boom"); } });
    assert.equal(await dbStatus(), "error");
  });
});

describe("rate limit", () => {
  test("blocks after the limit, in memory", async () => {
    const t = 1_000_000;
    const r = [];
    for (let i = 0; i < 4; i++) r.push(await checkRate("k", 3, 60, t));
    assert.deepEqual(r.map((x) => x.ok), [true, true, true, false]);
    assert.ok(r[3].retryAfterSec >= 1 && r[3].retryAfterSec <= 60);
  });
  test("a new window resets the count", async () => {
    for (let i = 0; i < 4; i++) await checkRate("k", 3, 60, 0);
    assert.equal((await checkRate("k", 3, 60, 61_000)).ok, true);
  });
  test("is shared through Postgres", async () => {
    setDbForTests(pglite());
    const r = [];
    for (let i = 0; i < 3; i++) r.push((await checkRate("k", 2, 60, 5)).ok);
    assert.deepEqual(r, [true, true, false]);
  });
  test("falls back to memory when the database fails", async () => {
    setDbForTests({ query: async () => { throw new Error("down"); } });
    assert.equal((await checkRate("k", 1, 60, 5)).ok, true);
    assert.equal((await checkRate("k", 1, 60, 5)).ok, false);
  });
});

describe("request reading", () => {
  test("rejects oversized bodies, declared or streamed", async () => {
    const big = JSON.stringify({ text: "a".repeat(5000) });
    const a = await readJsonLimited(req(big, { "content-length": String(big.length) }), 1000);
    assert.equal(a.ok === false && a.status, 413);
    const b = await readJsonLimited(new Request("http://x", { method: "POST", body: big }), 1000);
    assert.equal(b.ok === false && b.status, 413);
  });
  test("rejects invalid JSON and empty bodies", async () => {
    const a = await readJsonLimited(req("{nope"), 1000);
    assert.equal(a.ok === false && a.status, 400);
    const b = await readJsonLimited(new Request("http://x", { method: "POST" }), 1000);
    assert.equal(b.ok === false && b.status, 400);
  });
  test("visitor key is stable, anonymous and per IP", () => {
    const a = visitorKey(req("{}", { "x-forwarded-for": "1.2.3.4, 9.9.9.9" }));
    assert.equal(a, visitorKey(req("{}", { "x-forwarded-for": "1.2.3.4" })));
    assert.notEqual(a, visitorKey(req("{}", { "x-forwarded-for": "5.6.7.8" })));
    assert.ok(!a.includes("1.2.3.4"));
  });
});

describe("POST /api/audit guard", () => {
  test("still audits (degraded without a key) and validates input", async () => {
    const ok = await handleAuditRequest(req(JSON.stringify({ text: "Please build a simple website by 15 March 2026." })), noLlm);
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).mode, "degraded");
    const empty = await handleAuditRequest(req(JSON.stringify({ text: "   " })), noLlm);
    assert.equal(empty.status, 400);
    const huge = await handleAuditRequest(req(JSON.stringify({ text: "x".repeat(200_000) })), noLlm);
    assert.equal(huge.status, 413);
  });
  test("returns a friendly 429 with Retry-After when called too fast", async () => {
    process.env.RATE_LIMIT_AUDIT_PER_MIN = "2";
    try {
      const h = { "x-forwarded-for": "7.7.7.7" };
      const body = JSON.stringify({ text: "hello there, please build me a site" });
      const codes = [];
      for (let i = 0; i < 3; i++) codes.push((await handleAuditRequest(req(body, h), noLlm)).status);
      assert.deepEqual(codes, [200, 200, 429]);
      const r = await handleAuditRequest(req(body, h), noLlm);
      assert.ok(Number(r.headers.get("retry-after")) >= 1);
      const j = await r.json();
      assert.equal(j.ok, false);
      assert.match(j.error, /wait/);
      // another visitor is unaffected
      assert.equal((await handleAuditRequest(req(body, { "x-forwarded-for": "8.8.8.8" }), noLlm)).status, 200);
    } finally { delete process.env.RATE_LIMIT_AUDIT_PER_MIN; }
  });
});

test("audit falls back to the scanner when the AI is too slow", async () => {
  const { handleAudit } = await import("../app/api/audit/handler");
  process.env.AUDIT_AI_BUDGET_MS = "150";
  try {
    const slow = { complete: () => new Promise<string>(() => {}) };
    const t0 = Date.now();
    const r = await handleAudit({ text: "We need a website. Budget is $5,000 and we want it by 1 June 2027." }, () => slow as never);
    assert.ok(Date.now() - t0 < 3000);
    assert.ok(r.ok && r.mode === "degraded" && typeof r.notice === "string");
  } finally { delete process.env.AUDIT_AI_BUDGET_MS; }
});
