# BriefReady frontend

## First run (once)
```bash
npm install          # installs Next.js, React and Tailwind (listed in package.json)
npm test             # 174 tests, no API key needed
npm run dev          # open http://localhost:3000
```
`.env.local` is read automatically by Next.js (LLM_PROVIDER, LLM_API_KEY, LLM_MODEL).
Without a key, the app still works in "scanner only" mode and says so on screen.

For the demo, `npm run build` then `npm start` is faster than `npm run dev`.

## How it fits together
```
app/page.tsx                 -> components/BriefReadyApp.tsx (the whole UI, runs in the browser)
app/api/audit/route.ts       -> app/api/audit/handler.ts -> pipeline.ts (Stage 1 -> Gemini -> Stage 3)
```
- The browser sends `{ text, maskPII }` to `/api/audit`. The server returns Gemini's checked answer and the pre-scan.
- The browser runs **Stage 3 itself** (`lib/session.ts -> computeAudit`). So "Mark confirmed", edits and ticks update instantly, without calling Gemini again.
- Everything is saved in the browser's localStorage (`lib/storage.ts`). "Clear all saved data" is in the Recent menu.

| Folder | What's inside |
|---|---|
| `components/` | `HeaderBar` (score ring, examples, recent), `EvidencePane` (paste box, highlighted message, reply drawer), `AuditBoard` (What we found), `BriefView` (brief and checklist), `QuestionsView`, `ConfirmForm`, `ui` (buttons, badges, icons, toast) |
| `lib/` | `labels.ts` (every word shown to users), `session.ts`, `storage.ts`, `highlight.ts`, `format.ts` (copy and download texts), `samples.ts` |
| `pii.ts` | hides emails and phone numbers from Gemini, then restores them before quotes are checked |
| `stage3/confirmations.ts` | "Mark confirmed": a person's confirmation, shown as "confirmed by you". The client's own written words always win over it. |

## Changing wording
All labels are in `lib/labels.ts`, the samples in `lib/samples.ts`, and the "Mark confirmed" hints in `components/ConfirmForm.tsx`.

## If `npm run build` fails on TypeScript
The project uses TypeScript 7. If Next.js complains about it, run `npm install -D typescript@5`, then build again.
