# Roadmap

What we built, what we chose not to build and why, and what comes next. Honest status first.

## Delivered for Round 3

| Item | Status |
|---|---|
| Browser extension for Gmail and WhatsApp Web (side panel, audit, scope alarm) | Done. Paste-based. Tested in Chromium and on Gmail and WhatsApp Web. |
| Client answer link | Done. Private link, one submission, answers re-audited, expires in 14 days. |
| Scope-creep alarm | Done. AI proposes, code verifies; rule-based fallback when the AI is down. |
| Brief export: copy, Markdown, PDF (browser print), tasks CSV | Done |
| `.txt`, `.md`, `.eml` upload | Done |
| Sign in with Google, demo account with its login shown on the sign-in screen, practice mailbox (Inbox, Starred, Sent, Drafts, Spam, Compose, Reply, Forward, search) and chat | Done (Google needs your own OAuth keys) |
| Briefs saved to a Google account, so they follow the user across devices | Done. The demo account stays on its own browser. |
| Reliability: bad input, empty states, refresh, double actions, slow or missing AI | Done and tested |

## Decisions we made, and why

| What | Decision | Why |
|---|---|---|
| Extension reads the open Gmail or WhatsApp thread | **Replaced** by paste | Both sites change their page structure without notice, so reading would break silently. Pasting works the same everywhere and sends only what the person chooses. |
| Client approves the brief through the link | **Not built** | Approval has legal meaning and needs identity and clear consent wording. We lock the agreed scope on the freelancer's side instead. |
| PDF and audio upload | **Not built** | Scanned PDFs and speech-to-text make mistakes, and our promise is that quotes are the client's exact words. It needs a "review the extracted text first" step we had no time to build safely. |
| Live Notion, Jira, Linear, Slack, Gmail connections | **Not built** | Each needs its own OAuth app and review process and cannot be tested offline. Exports are import-ready files. |
| Company-name masking | **Not built** | Emails and phones are masked reliably; reliable company-name detection is not possible with simple rules. |
| Cached demo result when the AI is down | **Replaced** | A fake "sample result" would be dishonest. The app now falls back to a real scanner-only audit with a visible notice. |

## Next (about 4 weeks)

1. Chrome Web Store and Edge Add-ons listing, so no "Load unpacked".
2. One saved lock **per conversation** in the panel (needs a safe way to tell conversations apart without reading the page).
3. Text-PDF upload with the extracted text shown for review before checking.
4. Email sign-in for people without a Google account (Google users already get their briefs on every device).

## Later

- Live Notion, Jira and Linear export through OAuth.
- Audio notes: transcribe, show the transcript, let the user fix it, then check.
- Client approval with identity and a timestamped agreed version.
- Teams: shared briefs, roles, an activity log.
- More languages for the scanner and the questions.
- Change-request document generated from flagged scope changes.
