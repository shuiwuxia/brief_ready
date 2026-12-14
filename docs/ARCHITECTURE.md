# How BriefReady is built

A guide for anyone who wants to change or rebuild it. The user-facing README is in the repo root.

## The idea

BriefReady turns a messy client message into a brief, and every point it shows must be backed by the client's exact words. The AI only **proposes**; our own code **verifies** each proposal against the source text and drops what it cannot find.

```
 pasted text / file / extension panel
            │
            ▼
  Stage 1  Pre-scan (code)       dates, amounts, vague words, emails, phones, with positions
  Stage 2  LLM extraction        strict JSON, validated with Zod (pipeline.ts, extract.ts, prompt.ts)
  Stage 3  Verification (code)   every quote must appear in the source; unproven items are dropped
            │
            ▼
  brief · checklist · questions · readiness score
```

## How a request flows

```
app/page.tsx                  server gate: signed out -> LoginScreen, signed in -> BriefReadyApp
components/BriefReadyApp.tsx  the whole interface; runs in the browser
app/api/audit/route.ts        -> handler.ts -> pipeline.ts (Stage 1 -> model -> Stage 2 checks)
```

- The browser sends `{ text, maskPII }` to `/api/audit`. The server returns the model's checked answer and the pre-scan.
- The browser runs **Stage 3 itself** (`lib/session.ts`, `computeAudit`), so "Mark confirmed", edits and ticks update instantly without calling the model again.
- If the AI is missing, slow (40 to 45 second budget) or failing, the server returns a scanner-only result with a visible notice. The app never hangs and never shows a fake sample.

## Folder map

| Folder or file | What is in it |
|---|---|
| `app/` | Pages and API routes: `/api/audit`, `/api/scope-check`, `/api/links`, `/api/briefs`, `/api/auth/*`, `/api/health`; pages `/`, `/extension`, `/a/[id]` (client answer page), `/demo/mail`, `/demo/chat` |
| `components/` | `BriefReadyApp`, `HeaderBar`, `EvidencePane` (paste box and highlighted message), `AuditBoard`, `BriefView`, `QuestionsView`, `AnswerLinkPanel`, `ScopePanel`, `AnswerPage`, `LoginScreen`, `AccountMenu`, `PracticePage` (demo mail and chat), `ui` |
| `lib/` | `labels.ts` (every word shown to users), `samples.ts` (example messages), `session.ts`, `storage.ts`, `briefsClient.ts`, `exports.ts`, `upload.ts`, `demoCredentials.ts`, clients for the API routes |
| `prescan.ts`, `lexicon.ts`, `extract.ts`, `prompt.ts`, `providers.ts`, `pipeline.ts`, `schemas.ts`, `pii.ts` | Stages 1 and 2, the model client (Gemini) and privacy masking |
| `stage3/` | Verification, brief, checklist, questions, readiness score |
| `scope/` | The scope-creep alarm: values, lock, AI proposal, rule-based fallback, verification |
| `server/` | Database (`db.ts`, `schema.ts`), rate limits, request reading, answer links, saved briefs, sessions, Google sign-in |
| `extcore/` | The side panel (plain DOM in a Shadow root), shared by the extension and the practice pages |
| `extension/` | The Chrome (Manifest V3) shell: content script, background worker, options page |
| `scripts/` | `dev-db.ts` (throw-away Postgres), `fake-llm.ts` (fake Gemini), `build-extension.ts`, `e2e.sh` |
| `tests/`, `stage3/tests/`, `*.test.ts` | Unit tests (`npm test`) |
| `e2e/` | Browser journeys (`npm run e2e`) |
| `hardcases/` | Hard messages for the live model (`npm run hard`) |

## Where your data goes

| Data | Where | For how long |
|---|---|---|
| Briefs, edits, locks | Browser `localStorage` | Until the user clears it ("Clear all saved data") |
| Briefs of a Google user | Also Postgres, filed under a hash of the verified email | Until the user clears it |
| Client answer links | Postgres. Link id is 128 random bits; the owner key is stored only as a hash | 14 days |
| Rate-limit counters | Postgres, or memory if there is no database. Visitor key is a hash of the IP | Short windows |
| Session | Signed cookie (`AUTH_SECRET`); demo sessions last 24 hours, Google sessions 7 days | |

Emails and phone numbers are replaced before text goes to the AI and restored before quotes are checked. Company names are not masked.

## Changing things

| I want to change… | Edit |
|---|---|
| A word users see | `lib/labels.ts` |
| The example messages | `lib/samples.ts` |
| The 16 standard decisions or the questions | `stage3/` and `prompt.ts` |
| The AI model or provider | `.env.local` (`LLM_*`). A new provider goes in `providers.ts` |
| The demo login | `lib/demoCredentials.ts` |
| What the scope alarm flags | `scope/` (code rules in `scope/check.ts`, the AI part in `scope/ai.ts`) |
| The demo mail and chat contents | `app/demo/mail/page.tsx`, `app/demo/chat/page.tsx` |

After a change, run `npm test` and `npm run typecheck`. For the extension also run `npm run build:extension` (it refreshes `public/briefready-extension.zip`).

## Running without real services

- No AI key: the app uses the scanner only and says so.
- No database: everything works except client answer links and saving briefs to an account.
- No Google keys: the Google button explains it is not set up; the demo account still works.
- Fully offline test setup: `npm run dev:db` (Postgres in memory) and `npm run dev:llm` (a fake Gemini). `npm run e2e` starts both for you.
