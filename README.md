# BriefReady

**Know what the client agreed to before you quote.**
BriefReady reads a client's request (email, Slack or WhatsApp text), shows what they clearly asked for, what is vague and what is missing, builds a brief from confirmed details only, sends the right questions, and warns you when a later message goes beyond what was agreed.

Live app: https://brief-ready-gray-theta.vercel.app

The core promise: **every point the app shows is backed by the client's exact words.** The AI only *proposes*; our own code checks each proposal against the source text and drops anything it cannot find. Nothing unproven reaches the brief.

---

## What you can do with it

| Feature | What it does |
|---|---|
| **Audit** | Paste a message (or open a `.txt`, `.md` or `.eml` file). See a readiness score, a map of 16 standard project decisions, and every point with the client's quote as proof. |
| **Brief and checklist** | Built only from confirmed details. Edit lines in place. Copy, download as Markdown, save as PDF (browser print), or download a task list as CSV. |
| **Questions** | Ranked questions (blockers first), ready to copy for email or Slack. |
| **Client answer link** *(improvement 2)* | One click turns the questions into a private link. The client answers on their phone with no login. Answers come back into your brief on their own and the score updates. |
| **Scope-creep alarm** *(improvement 3)* | Lock what was agreed. When the client writes again, paste the new message: BriefReady flags new work, a moved date, a changed budget or a conflict, each with the client's quote, and drafts two replies. |
| **Browser extension** *(improvement 1)* | A side panel on Gmail and WhatsApp Web with the same audit and scope alarm. You copy the client's message and paste it into the panel. The extension never reads the page. |
| **Sign-in** | "Sign in with Google", or the demo account. The demo login (`demo@briefready.app` / `demo1234`) is shown on the sign-in screen and already filled in. It also opens a practice mailbox (Inbox, Starred, Sent, Drafts, Spam, Compose, Reply, Forward, search) and chat for trying the extension. Google users' briefs follow them to other devices. |

Exports to Notion, Jira and Linear are **files you import yourself** (Markdown and CSV), not live connections.

---

## Try it in two minutes (for judges)

1. Open the live app. The demo login (`demo@briefready.app` / `demo1234`) is shown and already filled in: press **Use the demo account**.
2. Press **Try the demo with an example message**. You get the score, the scope map and the questions.
3. Open **Email & chat** in the header, then **Open the practice mailbox**. Press **Copy** under the client's message, open the **BriefReady** button at the bottom right, paste, and press **Check this message**. Press **Lock as agreed scope**.
4. Press **Client writes again** (bottom left), copy the new message, paste it under "When the client writes again" and press **Check for changes**.
5. Back in the app, open the **Questions** tab and press **Create link**. Open the link in another tab and answer as the client. The owner page updates by itself within about 10 seconds.

The extension install steps are on the **Email & chat** page for every signed-in user.

---

## Run it on your own computer

**You need:** Node.js 20.9 or newer (22 recommended) and npm. A Gemini API key is optional (see below).

```bash
git clone https://github.com/shuiwuxia/brief_ready.git
cd brief_ready
npm install
cp .env.example .env.local      # on Windows: copy .env.example .env.local
npm run dev                      # open http://localhost:3000
```

Open `.env.local` and fill in what you have:

| Variable | Needed? | What it does |
|---|---|---|
| `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` | Optional | The AI. Without them the app still works in **scanner-only mode** (dates, amounts, vague words and common phrases, with a banner saying so). Get a Gemini key at https://aistudio.google.com/apikey. |
| `AUTH_SECRET` | Optional locally, **required in production** | Any random string of 16+ characters. Signs the login cookie. `openssl rand -base64 32` makes one. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional | Turns on "Sign in with Google". Without them the button explains it is not set up and the demo account still works. |
| `DATABASE_URL` | Optional | A Postgres URL. Needed only for **client answer links**. Without it the rest of the app works and the link feature explains why it is off. |

**Never commit `.env.local`.** It is already in `.gitignore`.

### Sign in with Google (optional)

1. Google Cloud Console → APIs & Services → Credentials → **Create credentials → OAuth client ID → Web application**.
2. Add these **Authorized redirect URIs**: `http://localhost:3000/api/auth/google/callback` and `https://YOUR-DOMAIN/api/auth/google/callback`.
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

### Database for answer links (optional)

Any Postgres works. The tables are created automatically on first use.

- **On Vercel:** Project → **Storage** → **Create Database** → **Neon** → connect it to the project. Vercel adds `DATABASE_URL` for you. Redeploy.
- **Locally, without installing Postgres:** run `npm run dev:db` in a second terminal. It starts a small in-memory Postgres on port 5433. Then set
  `DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres`.

### Run without any API key or internet (fake AI)

```bash
npm run dev:db      # terminal 1: throw-away database
npm run dev:llm     # terminal 2: a fake Gemini that answers from the text itself
# terminal 3: set LLM_PROVIDER=gemini LLM_API_KEY=x LLM_MODEL=fake LLM_BASE_URL=http://127.0.0.1:5555/v1beta
npm run dev
```

### The Chrome extension

The app serves a ready-made file at `/briefready-extension.zip`. To build it yourself:

```bash
npm run build:extension          # writes extension/dist and public/briefready-extension.zip
```

Install: unzip → open `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → choose the unzipped folder (the one with `manifest.json`). Right-click the extension icon → **Options** to point it at your own BriefReady address (default: the live app).

---

## Tests

```bash
npm test             # 276 automated tests (about 2 minutes)
npm run typecheck    # TypeScript
npm run e2e          # browser journeys (needs: pip install playwright && playwright install chromium)
npm run hard         # live Gemini hard cases (needs a real API key in .env.local)
```

`npm run e2e` starts its own database, fake AI and app, and runs nine journeys in a real browser: the main journey, the answer link, the scope alarm, login plus the practice pages, upload plus export plus demo, the extension loaded in Chromium, mobile layout, briefs following a Google user to a second device, and the demo sign-in plus every mailbox folder. See [docs/TEST_REPORT.md](docs/TEST_REPORT.md) for what is covered and what is not.

---

## How it works

```
 pasted text / file / extension panel
            │
            ▼
  1. Pre-scan (code)        dates, amounts, vague words, emails, phones, with their positions
  2. LLM extraction         structured JSON, validated with Zod
  3. Verification (code)    every quote must appear in the source; unproven items are dropped
            │
            ▼
  brief · checklist · questions · readiness score
```

- **Grounding.** Stage 3 keeps an item only if its quote is found in the client's text. Unconfirmed fields stay "To be confirmed", locked by code.
- **Privacy.** Email addresses and phone numbers are replaced before text goes to the AI. Briefs live in your browser (localStorage). If you sign in with Google, a copy is also kept on your account, filed under a hash of your email, so it follows you to another device; Clear data removes that copy too. Demo accounts are never synced. Answer links expire after 14 days.
- **Answer links.** 128-bit random ids; the owner's key is stored only as a hash; one submission per link; answers go through the same verification as any reply.
- **Scope alarm.** The AI proposes flags; code keeps a flag only if its quote is really in the new message, a changed date or amount really differs from the locked one, and the agreed point it points to exists. If the AI is down or slow, built-in rules still catch changed dates, changed amounts and "can you also add…" wording.
- **Limits.** Message size caps, per-visitor rate limits, a time budget on every AI call so a slow AI cannot hang a page.

### Folder map

| Folder | What is in it |
|---|---|
| `app/` | Pages and API routes (`/api/audit`, `/api/scope-check`, `/api/links`, `/api/auth/*`, `/api/health`) |
| `components/`, `lib/` | The web interface and its helpers |
| `prescan.ts`, `extract.ts`, `prompt.ts`, `providers.ts`, `pipeline.ts` | Stages 1 and 2 and the LLM client |
| `stage3/` | Stage 3: verification, brief, checklist, questions, readiness score |
| `scope/` | The scope-creep alarm |
| `server/` | Database, rate limits, answer links, sessions, Google sign-in |
| `extcore/`, `extension/` | The side panel (shared with the practice pages) and the Chrome extension shell |
| `tests/`, `e2e/`, `hardcases/` | Unit tests, browser journeys, live-AI hard cases |
| `docs/`, `ROADMAP.md` | Test report and roadmap |

---

## Deploy to Vercel

1. Push the repo to GitHub and import it in Vercel (framework: Next.js, no build settings needed).
2. Settings → **Environment Variables** (Production): `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`, `AUTH_SECRET`, and optionally `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
3. Storage → create a Neon database and connect it (adds `DATABASE_URL`).
4. Redeploy. Open `/api/health` to see which features are on.

---

## Known limits (honest list)

- The extension is **paste-based by design** and is not in the Chrome Web Store, so it loads unpacked. We could not sign in to real Gmail or WhatsApp accounts to test it there; the tests run it in Chromium on stand-in pages at the real addresses and on the in-app practice pages.
- The panel keeps **one lock per site**, not one per conversation. Press **Start over** when you switch client.
- No PDF or audio upload. Live Gmail, Slack, Notion, Jira and Linear connections are not built; exports are files.
- Company names are not masked from the AI; only emails and phone numbers are.
- Briefs are stored per browser. There is no sync between devices.

More in [ROADMAP.md](ROADMAP.md).

## Team

M. Sri Kruthi (tech lead, backend and AI pipeline) and A. Ranvitha Reddy (frontend, product and testing). B.Tech students, IIIT Raichur.
