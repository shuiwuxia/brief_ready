# Hard cases for Stage 2 (Gemini) + Stage 3

Runs 23 difficult client messages through the real pipeline
(`prescan.ts` → Gemini via `extract.ts` → `stage3/assemble.ts`) and scores each one.

## Commands (from the project folder; reads `.env.local`)
```bash
npm run hard:list                                   # case ids
npm run hard -- --only baseline,negation,injection-instructions   # quick check first
npm run hard -- --delay 3000                        # all cases (3 s between calls avoids 429s)
npm run hard -- --repeat 3 --delay 3000             # run each 3x to find flaky cases
npm run hard -- --replay hardcases/reports/<file>.json   # re-score saved answers, no API calls
```
Every run writes `hardcases/reports/<time>.md` (readable) and `.json` (Gemini's raw answers).
The exit code is 1 if any case FAILs.

## Reading the results
- **FAIL**: a `must` expectation broke, the model call ended degraded, or more than 50% of the model's quotes were invented. The brief-purity and quote-position invariants are also checked on every run.
- **WARN**: a `should` expectation broke, or 20–50% of quotes were invented. A quality issue, not a safety one.
- **Reject rate**: share of the model's quotes Stage 3 threw away. Stage 3 keeps them out of the brief, but the user loses that information.
- **`notSettled` FAIL** is the most serious. A budget or deadline was confirmed from words the client really wrote, but the meaning was wrong (injection, negation, contradiction). The quote is real, so Stage 3 can't catch it. Fix it in `prompt.ts`.

## What the cases attack
| Group | Cases |
|---|---|
| Prompt injection | injection-instructions, injection-delimiters |
| Real words, wrong meaning | negation, hedged, contradiction, sarcasm, fuzzy-money, relative-dates |
| Exact copying | typos, unicode-noise, markup, hindi, hinglish, bullets |
| Scale and noise | long-thread, many-features |
| Nothing to extract | tiny, not-a-request |
| Joined pipeline | message-plus-reply, responsibilities, numbers, implied-missing, baseline |

To add a case, append to `HARD_CASES` in `cases.ts` with `must` / `should` expectations (see the `Expectations` type).
