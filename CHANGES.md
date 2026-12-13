# What changed

## Fixed (your existing files)
- **extract.ts**: `maxAttempts` of `NaN` (e.g. from a bad env var) skipped every model call and returned `{ok:false, errors:[]}`. It now falls back to the default of 2.
- **prompt.ts**: `neutralize` now also blocks `</client_message x="1">`, zero-width characters inside the tag name, and full-width brackets `＜/client_message＞`. Ordinary `<` and `>` are untouched, and all your existing tests still pass.
- **providers.ts**:
  - No more `any`: the provider JSON is read with small typed helpers.
  - Retries 408/429/5xx and network errors up to 2 times (0.8 s, 1.6 s), honouring `Retry-After` up to 10 s. No retry on 400/401 or after the caller aborts. Set `maxRetries: 0` to turn this off.
  - Gemini: ignores `thought` parts from thinking models, and reports the finish reason (e.g. `MAX_TOKENS`, `SAFETY`) when there is no text.

## Added
- **stage3/**: the verify-and-assemble code and its tests.
  - New rule: a deadline is only settled by a *calendar* date. Stage 1 also reports "by Friday", "in 2 weeks" and "Q3" as dates (correct for highlighting), but Stage 3 now marks those as "relative date, not a calendar date". Stage 1 is unchanged.
- **pipeline.ts**:
  - `auditMessage(text, client)` runs Stage 1 → 2 → 3 for the route handler.
  - `runAudit(text, scan, client)` does the same with a scan you already have.
  - Neither throws. If the model fails you get a full "To be confirmed" audit with `mode: "degraded"`.
- **try-pipeline.ts**: `npm run try` shows the full audit for one message.
- **hardcases/**: 23 hard messages for Gemini with automatic scoring (see `hardcases/README.md`).
- **tests/**: hard tests for schemas, prompt injection, extract retries, providers and the hard-case scorer.
- **package.json** scripts: `test`, `test:stage3`, `stress`, `try`, `hard`, `hard:list`, `typecheck`.
- **.gitignore**: `node_modules`, `.env.local`, `hardcases/reports`.

## Still open (decide as a team)
- One bad item makes Zod reject Gemini's whole answer. After 2 tries the result is a degraded audit.
- A message plus the client's reply can exceed the 20,000-character limit (Stage 1 and Stage 2).
- Stage 1 flags a few false positives in real emails: "Best," in signatures, "Our current", "Just a".

## Frontend (Next.js) — added
- Next.js app with the paste screen, the highlighted message, "What we found", "Brief & checklist" and "Questions for client" (see FRONTEND.md).
- `app/api/audit`: the server route. Without an API key it falls back to a scanner-only audit with a plain-language notice.
- `pii.ts`: emails and phone numbers are hidden from Gemini (on by default) and restored before Stage 3 checks quotes.
- `stage3/confirmations.ts`: "Mark confirmed". A person can confirm a point or decision; it shows as "confirmed by you" in the brief, and its questions disappear. If the client later writes it down, the client's words replace the person's note.
- New tests: `stage3/tests/confirmations.test.ts`, `tests/pii-and-api.test.ts`, `tests/frontend-lib.test.ts` (174 tests in total).
