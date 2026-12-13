import { test } from "node:test";
import assert from "node:assert/strict";
import { interpretFile } from "../lib/upload";

test("txt and md pass through", () => {
  const r = interpretFile("a.txt", 10, "Hello\r\nworld ");
  assert.deepEqual(r, { ok: true, text: "Hello\nworld", note: null });
  assert.equal(interpretFile("a.md", 3, "# hi").ok, true);
});
test("rejects wrong type, big, empty, binary", () => {
  assert.equal(interpretFile("a.pdf", 10, "x").ok, false);
  assert.equal(interpretFile("a.txt", 999_999, "x").ok, false);
  assert.equal(interpretFile("a.txt", 3, "   \n").ok, false);
  assert.equal(interpretFile("a.txt", 3, "ab\u0000cd").ok, false);
});
test("plain eml", () => {
  const raw = "From: Asha <a@x.com>\r\nSubject: Portal\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nWe need a portal.\r\nBudget 50k.";
  const r = interpretFile("m.eml", raw.length, raw);
  assert.ok(r.ok && r.text.includes("Subject: Portal") && r.text.includes("We need a portal."));
});
test("multipart eml prefers plain text and decodes quoted-printable", () => {
  const raw = ["From: a@x.com", "Subject: Hi", 'Content-Type: multipart/alternative; boundary="BB"', "", "--BB", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: quoted-printable", "", "Budget is =E2=82=B950,000=", " now", "--BB", "Content-Type: text/html", "", "<p>ignore me</p>", "--BB--", ""].join("\r\n");
  const r = interpretFile("m.eml", raw.length, raw);
  assert.ok(r.ok && r.text.includes("₹50,000 now") && !r.text.includes("ignore me"), JSON.stringify(r));
});
test("html-only eml and base64", () => {
  const html = "From: a@x.com\nContent-Type: text/html\n\n<div>Need <b>a site</b><br>by May</div><style>x{}</style>";
  const r = interpretFile("m.eml", html.length, html);
  assert.ok(r.ok && r.text.includes("Need a site\nby May"), JSON.stringify(r));
  const b64 = "From: a@x.com\nContent-Type: text/plain\nContent-Transfer-Encoding: base64\n\n" + Buffer.from("Hello from base64").toString("base64");
  const r2 = interpretFile("m.eml", b64.length, b64);
  assert.ok(r2.ok && r2.text.includes("Hello from base64"));
});
test("eml that is not an email", () => {
  assert.equal(interpretFile("m.eml", 20, "just some words\nnothing").ok, false);
});

import { makeTitle } from "../lib/session";
test("title uses the email subject", () => {
  assert.equal(makeTitle("From: A <a@x.com>\nSubject: Re: Booking portal\n\nHi, we need..."), "Booking portal");
  assert.equal(makeTitle("Hi there,\n\nWe need a site"), "We need a site");
});
