import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { getDb, setDbForTests, type Db } from "../server/db";
import { resetRateLimitMemory } from "../server/rateLimit";
import { createLink, getOwnerResult, getPublicLink, revokeLink, submitAnswers, validateCreate, type StoredQuestion } from "../server/links";
import { handleAnswer, handleCreateLink, handleGetPublic, handleOwnerResult, handleRevoke } from "../server/linksApi";
import { cleanText, renderAnswer } from "../lib/answerKinds";

function pglite(): Db {
  const p = new PGlite();
  return { query: async (sql, params) => ({ rows: (await p.query(sql, params as never[])).rows as Record<string, unknown>[] }) };
}
const QS = [
  { id: "q1", text: "What is your budget?", decisionId: "budget" },
  { id: "q2", text: "When do you need it by?", decisionId: "deadline" },
  { id: "q3", text: "Which platforms?", decisionId: "platform" },
  { id: "q4", text: "Who signs off?", decisionId: "decision-maker" },
];
let db: Db;
beforeEach(async () => { db = pglite(); setDbForTests(db); await getDb(); resetRateLimitMemory(); });

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://x/api", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const get = (headers: Record<string, string> = {}) => new Request("http://x/api", { headers });

describe("answer rendering", () => {
  const today = new Date("2026-03-01T10:00:00Z");
  test("dates and money are written in a form the audit can read", () => {
    assert.deepEqual(renderAnswer({ kind: "date" }, { questionId: "a", date: "2026-03-15" }, today), { ok: true, skipped: false, unsure: false, display: "15 March 2026" });
    assert.equal((renderAnswer({ kind: "money" }, { questionId: "a", amount: "50,000", currency: "INR" }) as { display: string }).display, "₹50,000");
    assert.equal((renderAnswer({ kind: "money" }, { questionId: "a", amount: "4500.5", currency: "USD" }) as { display: string }).display, "$4,500.5");
  });
  test("rejects impossible or silly values", () => {
    for (const date of ["2026-02-30", "15/03/2026", "2026-13-01", "2020-01-01", "2099-01-01", "<script>"]) {
      assert.equal(renderAnswer({ kind: "date" }, { questionId: "a", date }, today).ok, false, date);
    }
    for (const amount of ["-5", "0", "abc", "1e9", "99999999999999", "5.123"]) {
      assert.equal(renderAnswer({ kind: "money" }, { questionId: "a", amount, currency: "INR" }).ok, false, amount);
    }
    assert.equal(renderAnswer({ kind: "money" }, { questionId: "a", amount: "5", currency: "XXX" }).ok, false);
    assert.equal(renderAnswer({ kind: "choice", options: ["Website"] }, { questionId: "a", choices: ["Hacked"] }).ok, false);
  });
  test("blank means skipped, unsure is its own answer, text is cleaned", () => {
    assert.equal((renderAnswer({ kind: "text" }, { questionId: "a", text: "   " }) as { skipped: boolean }).skipped, true);
    assert.deepEqual(renderAnswer({ kind: "date" }, { questionId: "a", unsure: true }), { ok: true, skipped: false, unsure: true, display: "Not decided yet" });
    assert.equal(cleanText("a‮b​c\n\n d"), "a b c d");
    assert.equal(renderAnswer({ kind: "text" }, { questionId: "a", text: "x".repeat(2001) }).ok, false);
  });
});

describe("creating a link", () => {
  test("input kind comes from the decision, not from the client", () => {
    const v = validateCreate({ questions: [{ id: "q1", text: "Budget?", decisionId: "budget", kind: "choice", options: ["evil"] }] });
    assert.ok(v.ok);
    if (v.ok) { assert.equal(v.questions[0].kind, "money"); assert.equal(v.questions[0].options, undefined); }
  });
  test("rejects empty, too many, too long and malformed questions", () => {
    assert.equal(validateCreate({ questions: [] }).ok, false);
    assert.equal(validateCreate({ questions: Array.from({ length: 13 }, (_, i) => ({ text: "q" + i })) }).ok, false);
    assert.equal(validateCreate({ questions: [{ text: "x".repeat(401) }] }).ok, false);
    assert.equal(validateCreate({ questions: [{ text: "   " }] }).ok, false);
    assert.equal(validateCreate({ questions: ["nope"] }).ok, false);
    assert.equal(validateCreate(null).ok, false);
  });
  test("duplicate ids are made unique", () => {
    const v = validateCreate({ questions: [{ id: "a", text: "one" }, { id: "a", text: "two" }] });
    assert.ok(v.ok && new Set(v.questions.map((q) => q.id)).size === 2);
  });
});

describe("the whole journey", () => {
  async function make() {
    const v = validateCreate({ from: "Asha", questions: QS });
    assert.ok(v.ok);
    return createLink(db, v as { from: string; questions: StoredQuestion[] });
  }
  test("create → client sees questions only → answers once → owner reads them", async () => {
    const link = await make();
    assert.ok(link.id.length >= 20 && link.ownerKey.length >= 30);
    const pub = await getPublicLink(db, link.id);
    assert.equal(pub.state, "open");
    if (pub.state === "open") {
      assert.equal(pub.from, "Asha");
      assert.equal(pub.questions.length, 4);
      assert.ok(!JSON.stringify(pub).includes(link.ownerKey));
    }
    assert.equal((await getOwnerResult(db, link.id, link.ownerKey))?.status, "open");

    const res = await submitAnswers(db, link.id, { answers: [
      { questionId: "q1", amount: "50000", currency: "INR" },
      { questionId: "q2", date: "2099-01-01".replace("2099", String(new Date().getUTCFullYear() + 1)) },
      { questionId: "q3", choices: ["Website", "iPhone app"] },
      { questionId: "q4", text: "Me, Asha Rao" },
    ] });
    assert.deepEqual(res, { state: "ok" });
    const out = await getOwnerResult(db, link.id, link.ownerKey);
    assert.equal(out?.status, "answered");
    assert.deepEqual(out?.answers.map((a) => [a.label, a.display]).slice(0, 1), [["Budget", "₹50,000"]]);
    assert.equal(out?.answers[2].display, "Website, iPhone app");
    assert.equal((await getPublicLink(db, link.id)).state, "answered");
  });

  test("a second or simultaneous submit cannot overwrite the first", async () => {
    const link = await make();
    const mk = (t: string) => ({ answers: [{ questionId: "q4", text: t }] });
    const results = await Promise.all([submitAnswers(db, link.id, mk("first")), submitAnswers(db, link.id, mk("second")), submitAnswers(db, link.id, mk("third"))]);
    assert.equal(results.filter((r) => r.state === "ok").length, 1);
    assert.equal(results.filter((r) => r.state === "answered").length, 2);
    const out = await getOwnerResult(db, link.id, link.ownerKey);
    assert.equal(out?.answers.length, 1);
    assert.ok(["first", "second", "third"].includes(out!.answers[0].display));
    assert.equal((await submitAnswers(db, link.id, mk("late"))).state, "answered");
  });

  test("expired links cannot be answered or viewed", async () => {
    const link = await make();
    await db.query("UPDATE answer_links SET expires_at = now() - interval '1 minute' WHERE id = $1", [link.id]);
    assert.equal((await getPublicLink(db, link.id)).state, "expired");
    assert.equal((await submitAnswers(db, link.id, { answers: [{ questionId: "q4", text: "x" }] })).state, "expired");
    assert.equal((await getOwnerResult(db, link.id, link.ownerKey))?.status, "expired");
  });

  test("only the owner key reads results or cancels; cancelled links vanish for the client", async () => {
    const link = await make();
    assert.equal(await getOwnerResult(db, link.id, "wrong-key"), null);
    assert.equal(await getOwnerResult(db, link.id, ""), null);
    assert.equal(await revokeLink(db, link.id, "wrong-key"), false);
    assert.equal((await getPublicLink(db, link.id)).state, "open");
    assert.equal(await revokeLink(db, link.id, link.ownerKey), true);
    assert.equal((await getPublicLink(db, link.id)).state, "gone");
    assert.equal((await submitAnswers(db, link.id, { answers: [{ questionId: "q4", text: "x" }] })).state, "gone");
  });

  test("bad answers are refused with a readable reason and the link stays open", async () => {
    const link = await make();
    const bad = [
      { answers: [] },
      { answers: [{ questionId: "nope", text: "x" }] },
      { answers: [{ questionId: "q4", text: "a" }, { questionId: "q4", text: "b" }] },
      { answers: [{ questionId: "q2", date: "2020-01-01" }] },
      { answers: [{ questionId: "q1", amount: "abc", currency: "INR" }] },
      { answers: [{ questionId: "q3", choices: ["x"] }] },
      { answers: [{ questionId: "q4", text: "   " }] },
      { answers: "nope" },
      null,
    ];
    for (const b of bad) {
      const r = await submitAnswers(db, link.id, b);
      assert.equal(r.state, "invalid", JSON.stringify(b));
      if (r.state === "invalid") assert.ok(r.error.length > 5);
    }
    assert.equal((await getPublicLink(db, link.id)).state, "open");
    assert.equal((await submitAnswers(db, link.id, { answers: [{ questionId: "q4", unsure: true }] })).state, "ok");
  });

  test("malformed or unknown ids are simply 'gone'", async () => {
    for (const id of ["", "x", "../../etc/passwd", "a".repeat(200), "'; DROP TABLE answer_links;--"]) {
      assert.equal((await getPublicLink(db, id)).state, "gone");
      assert.equal((await submitAnswers(db, id, { answers: [] })).state, "gone");
    }
    assert.equal((await db.query("SELECT count(*)::int AS n FROM answer_links")).rows[0].n, 0);
  });

  test("injection-looking answers are stored as plain text", async () => {
    const link = await make();
    const evil = "<img src=x onerror=alert(1)>'; DROP TABLE answer_links;--";
    await submitAnswers(db, link.id, { answers: [{ questionId: "q4", text: evil }] });
    const out = await getOwnerResult(db, link.id, link.ownerKey);
    assert.equal(out?.answers[0].display, evil);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM answer_links")).rows[0].n, 1);
  });
});

describe("HTTP layer", () => {
  test("works end to end and hides the database when it is not configured", async () => {
    const created = await handleCreateLink(post({ from: "Asha", questions: QS }));
    assert.equal(created.status, 201);
    const { id, ownerKey } = await created.json();
    const pub = await (await handleGetPublic(get(), id)).json();
    assert.equal(pub.state, "open");
    assert.equal((await handleOwnerResult(get(), id)).status, 404);
    assert.equal((await handleOwnerResult(get({ "x-owner-key": "nope" }), id)).status, 404);
    const a1 = await handleAnswer(post({ answers: [{ questionId: "q4", text: "Asha" }] }), id);
    assert.equal(a1.status, 200);
    const a2 = await handleAnswer(post({ answers: [{ questionId: "q4", text: "Again" }] }), id);
    assert.equal(a2.status, 409);
    assert.equal((await (await handleOwnerResult(get({ "x-owner-key": ownerKey }), id)).json()).status, "answered");
    assert.equal((await handleRevoke(get({ "x-owner-key": "nope" }), id)).status, 404);

    setDbForTests(null);
    const off = await handleCreateLink(post({ questions: QS }));
    assert.equal(off.status, 503);
    assert.equal((await off.json()).code, "no-db");
  });
  test("bad requests get 4xx, a database failure gets a calm 503", async () => {
    assert.equal((await handleCreateLink(post("{nope"))).status, 400);
    assert.equal((await handleCreateLink(post({ questions: [] }))).status, 400);
    assert.equal((await handleCreateLink(post({ questions: [{ text: "x".repeat(70_000) }] }))).status, 413);
    setDbForTests({ query: async () => { throw new Error("connection refused 10.0.0.5"); } });
    const r = await handleCreateLink(post({ questions: QS }));
    assert.equal(r.status, 503);
    assert.ok(!JSON.stringify(await r.json()).includes("10.0.0.5"));
  });
  test("link creation is rate limited", async () => {
    const h = { "x-forwarded-for": "9.9.9.9" };
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await handleCreateLink(post({ questions: QS }, h))).status);
    assert.equal(codes.filter((c) => c === 201).length, 20);
    assert.equal(codes[21], 429);
  });
});
