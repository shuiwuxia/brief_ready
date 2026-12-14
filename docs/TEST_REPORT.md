# Test report

Run on 14 December 2026. Everything below was run, and everything that failed along the way was fixed (see the end).

## 1. Automated tests: `npm test`

**276 tests, 276 pass, 0 fail.**

| Area | File | Tests |
|---|---|---|
| Stage 1 pre-scan | `prescan.test.ts` | 10 |
| Stage 2 extraction | `stage2.test.ts`, `tests/extract.test.ts`, `tests/prompt.test.ts`, `tests/providers.test.ts`, `tests/schemas.test.ts`, `tests/hardcases.test.ts` | 23, 10, 13, 9, 14, 10 |
| Stage 3 verification, brief, questions, score | `stage3/tests/*` | 42, 10, 17 |
| Privacy and API handler | `tests/pii-and-api.test.ts` | 8 |
| Interface helpers | `tests/frontend-lib.test.ts`, `tests/exports.test.ts`, `tests/upload.test.ts` | 11, 2, 7 |
| Database, rate limits, size caps, slow AI | `tests/server.test.ts` | 15 |
| Client answer links | `tests/links.test.ts` | 16 |
| Scope-creep alarm | `tests/scope.test.ts` | 33 |
| Extension side panel | `tests/panel.test.ts` | 11 |
| Sign-in cookies, Google token checks, demo login | `tests/auth.test.ts` | 5 |
| Briefs saved on a Google account (only Google users, one account cannot see another's, newer copy wins, size and rate limits) | `tests/briefs.test.ts` | 10 |

Examples of what these prove: a quote that is not in the client's text is dropped; prompt-injection text inside a message is neutralised; a forged login cookie is refused; a second submission of an answer link is refused; a slow AI falls back to the scanner instead of hanging; an oversized request gets a 413; the scope alarm discards an AI flag whose quote is invented; the panel sends only what was pasted.

## 2. Browser journeys: `npm run e2e`

Real Chromium, driven by Playwright. The AI is a fake Gemini server so runs are repeatable; the database is a throw-away Postgres.

| # | Journey | What it checks |
|---|---|---|
| 1 | Main journey | Paste, check, results, tabs, reply and re-audit |
| 2 | Client answer link | Create link; client answers with a double click; owner sees it in about 8 seconds; score and brief update; reload shows "Already sent"; wrong owner key gets 404; cancelled and unknown links show a friendly page |
| 3 | Scope alarm | Lock, check, double click gives one entry, harmless message passes, fabricated flag discarded with a note, AI-down fallback, state survives refresh, remove lock |
| 4 | Login and practice pages | Signed-out users only see the login page; Google not set up gives a clear message; demo account; extension steps for both account types; practice apps only for the demo account; forged cookie refused; full paste, lock, check flow on mail and chat; sign out |
| 5 | Upload, export, demo | Empty submit message; wrong type, binary and empty files rejected with a plain message; `.eml` read; double click; refresh; `.md` and `.csv` downloads; print view shows only the brief; "Try the demo" |
| 6 | Extension in Chromium | The packaged extension loaded unpacked; audit through its background worker; lock survives reload; nothing injected on other sites |
| 7 | Mobile layout | 375 px wide: no sideways scrolling on any screen |
| 8 | Briefs on a second device | A brief made in one browser appears in a second browser for the same Google account; another account and the demo account see nothing; signed-out and demo API calls get 401 |
| 9 | Demo sign-in and mailbox | Demo email and password are shown and pre-filled; a wrong password gets a clear message; Inbox, Starred, Sent, Drafts and Spam all work; Compose, Send, saved drafts, Star, Report spam and Not spam, Forward and search work; state survives a reload; mobile folder tabs |

## 3. Not covered

- **Real Gmail, WhatsApp Web, Google sign-in and live Gemini are checked by hand, not by the automated journeys.** Those services block automated sign-in and need private keys, so journeys 1 to 9 use stand-in pages at the real addresses, a signed test cookie and a fake AI so that runs are repeatable. The team tried the extension on real Gmail and WhatsApp Web, signed in with Google, and ran the deployed app with the live model. The real model was also checked with `npm run hard` (hard cases) in earlier rounds.
- **Google token checks.** The code checks the token's audience, issuer, expiry and verified email, and this is unit-tested.
- **Load testing.** Rate limits and size caps exist and are tested; we did not test heavy traffic.
- **Accessibility audit.** Labels, focus order and keyboard use were built in; no screen-reader review.

## 4. What testing found, and what we did about it

| Found | Fix |
|---|---|
| A rule read "Rs. 50,000" as two sentences | Sentence splitting no longer breaks after "Rs." |
| Text that looked like our own prompt tags could slip through | Tag-like text is neutralised in every prompt |
| Bare words like "also" or "price" raised false scope flags | Rules now need a real "also … add" pattern or a budget word |
| A slow AI could exceed the host's 60-second limit | Time budgets of 40–45 seconds, then a scanner fallback with a notice |
| The practice panel covered the chat's send button | The page makes room when the panel opens |
| The Questions tab scrolled sideways on a phone | Fixed the layout |
| An uploaded email got a messy title | The email's subject is used |
| Reading Gmail and WhatsApp pages could break without warning | Replaced by paste |
| A brief made on a laptop was missing on a phone, even for the same Google account | Briefs of Google users are now saved to the account and merged on sign-in (journey 8) |
| Several mailbox buttons in the practice mail (Sent, Starred, Spam, Compose) did nothing | All folders and Compose now work (journey 9) |
| Text said "saved only in this browser" for users whose briefs are also on their account | The wording now depends on the account type |
