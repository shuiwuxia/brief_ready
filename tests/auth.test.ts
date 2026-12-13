import { test } from "node:test";
import assert from "node:assert/strict";
import { createSessionValue, readSessionValue, parseCookies } from "../server/session";
import { profileFromIdToken } from "../server/google";

const K = "k".repeat(32);
test("session round trip, tamper, expiry, wrong key", () => {
  const v = createSessionValue({ kind: "demo", name: "Demo account" }, 60, 1_000_000, K)!;
  assert.deepEqual(readSessionValue(v, 1_000_000, K), { kind: "demo", name: "Demo account", email: undefined, picture: undefined });
  assert.equal(readSessionValue(v, 1_000_000 + 61_000, K), null);
  assert.equal(readSessionValue(v, 1_000_000, "x".repeat(32)), null);
  const [body, mac] = v.split(".");
  const forged = Buffer.from(JSON.stringify({ kind: "google", name: "Eve", exp: 9_999_999_999 })).toString("base64url");
  assert.equal(readSessionValue(`${forged}.${mac}`, 1_000_000, K), null);
  assert.equal(readSessionValue(`${body}.`, 1_000_000, K), null);
  assert.equal(readSessionValue("garbage", 1_000_000, K), null);
  assert.equal(readSessionValue(undefined, 1_000_000, K), null);
});
test("no key means no session", () => {
  assert.equal(createSessionValue({ kind: "demo", name: "x" }, 60, 0, null as never), null);
});
test("parseCookies", () => {
  assert.deepEqual(parseCookies("a=1; br_session=x.y; b=2=3"), { a: "1", br_session: "x.y", b: "2=3" });
});
const tok = (p: object) => `h.${Buffer.from(JSON.stringify(p)).toString("base64url")}.s`;
test("id_token checks", () => {
  const good = { aud: "cid", iss: "https://accounts.google.com", exp: 2_000_000_000, email: "a@b.com", email_verified: true, name: "Ann" };
  assert.deepEqual(profileFromIdToken(tok(good), "cid", 1_000), { name: "Ann", email: "a@b.com", picture: undefined });
  assert.equal(profileFromIdToken(tok({ ...good, aud: "other" }), "cid", 1_000), null);
  assert.equal(profileFromIdToken(tok({ ...good, iss: "https://evil.com" }), "cid", 1_000), null);
  assert.equal(profileFromIdToken(tok({ ...good, exp: 5 }), "cid", 10_000), null);
  assert.equal(profileFromIdToken(tok({ ...good, email_verified: false }), "cid", 1_000), null);
  assert.equal(profileFromIdToken("nope", "cid"), null);
});
