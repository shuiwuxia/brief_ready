# BriefReady

**Know what the client agreed to before you quote.**
BriefReady reads a client's request (email, Slack or WhatsApp text), shows what they clearly asked for, what is vague and what is missing, builds a brief from confirmed details only, sends the right questions, and warns you when a later message goes beyond what was agreed.

Live app: https://brief-ready-gray-theta.vercel.app

**Demo login (shown on the sign-in screen, already filled in):** `demo@briefready.app` / `demo1234`. You can also sign in with Google.

The core promise: **every point the app shows is backed by the client's exact words.** The AI only *proposes*; our own code checks each proposal against the source text and drops anything it cannot find. Nothing unproven reaches the brief.

## Round 3 at a glance

| Requirement | Where to find it |
|---|---|
| Three improvements: extension, client answer link, scope-creep alarm | All three are built and working. See the table below and the demo steps. |
| Finish open features, declare what is not built | [ROADMAP.md](ROADMAP.md) lists what was built, what was replaced or dropped, and why. |
| Reliability: bad input, empty state, refresh, same action twice | Covered by 276 automated tests and 9 browser journeys. See [docs/TEST_REPORT.md](docs/TEST_REPORT.md). |
| Usability: a stranger can finish the main journey | Sign-in screen with the demo login filled in, an example-message button, plain-language messages for every error. |
| Run it from this README | The "Run it on your own computer" section below. |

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

Follow these steps in order. Steps 1 to 4 work with **no API key, no database and no Google keys**; you add those later only if you want them.

### Step 1. Install two free tools

- **Node.js 20.9 or newer** (22 recommended): https://nodejs.org
- **Git**: https://git-scm.com

Check them (open a terminal; on Windows use PowerShell):

```bash
node -v      # should print v20.9.0 or higher
git --version
```

### Step 2. Get the code and install it

```bash
git clone https://github.com/shuiwuxia/brief_ready.git
cd brief_ready
npm install
```

`npm install` takes about a minute.

### Step 3. Create your settings file

```bash
cp .env.example .env.local        # Windows PowerShell: copy .env.example .env.local
```

You can leave it as it is for now. `.env.local` is private and never committed.

### Step 4. Start the app

```bash
npm run dev
```

Open http://localhost:3000. You should see the sign-in screen with the demo email and password already filled in. Press **Use the demo account**, then **Try the demo with an example message**. You get a readiness score, a scope map and ranked questions. Without an AI key a banner says the app is using its built-in scanner only.

### Step 5. Turn on the AI (recommended)

1. Get a free Gemini key at https://aistudio.google.com/apikey.
2. Put these three lines in `.env.local` (copy the exact names from `.env.example`):
   ```
   LLM_PROVIDER=gemini
   LLM_API_KEY=your-key-here
   LLM_MODEL=a-gemini-model-name      # model names: https://ai.google.dev/gemini-api/docs/models
   ```
3. Stop the app (Ctrl+C) and run `npm run dev` again.
4. Open http://localhost:3000/api/health. It should show `"llm":"configured"`.

### Step 6. Optional extras

| You want | Do this |
|---|---|
| **Client answer links** and **briefs that follow a Google user to other devices** | Needs a Postgres database. Easiest locally: in a second terminal run `npm run dev:db` (a throw-away database on port 5433), then add `DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres` to `.env.local` and restart. On Vercel use Neon (see "Deploy"). |
| **Sign in with Google** | See "Sign in with Google" below. |
| **The Chrome extension** | See "The Chrome extension" below. |
| **Production mode on your computer** (`npm run build` then `npm start`) | Add `AUTH_SECRET=` followed by any random text of 16+ characters to `.env.local` first. Without it, sign-in is refused in production mode. (`npm run dev` does not need it.) |

### Settings reference

| Variable | Needed? | What it does |
|---|---|---|
| `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` | Optional | The AI. Without them the app runs in **scanner-only mode** (dates, amounts, vague words and common phrases, with a banner saying so). |
| `AUTH_SECRET` | Optional locally, **required in production** | Signs the login cookie. Any random string of 16+ characters; `openssl rand -base64 32` makes one. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional | Turns on "Sign in with Google". Without them the button explains it is not set up and the demo account still works. |
| `DATABASE_URL` | Optional | A Postgres URL. Needed for client answer links and for saving a Google user's briefs across devices. Without it the rest of the app works and those two features explain why they are off. |

**Never commit `.env.local` or paste keys into issues or chats.** It is already in `.gitignore`.

### Sign in with Google (optional)

1. Google Cloud Console → APIs & Services → Credentials → **Create credentials → OAuth client ID → Web application**.
2. Add these **Authorized redirect URIs**: `http://localhost:3000/api/auth/google/callback` and `https://YOUR-DOMAIN/api/auth/google/callback`.
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then restart.
4. On the OAuth consent screen use only the basic scopes (`openid`, `email`, `profile`) and publish the app, so any Google account can sign in. Basic scopes need no Google verification; users may see an "unverified app" screen once.

### The Chrome extension

The app serves a ready-made file at `/briefready-extension.zip` (also linked on the **Email & chat** page after sign-in). To build it yourself:

```bash
npm run build:extension          # writes extension/dist and public/briefready-extension.zip
```

Install: unzip → open `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → choose the unzipped folder (the one with `manifest.json`). Right-click the extension icon → **Options** to point it at your own BriefReady address (default: the live app). Open Gmail or WhatsApp Web, press the **BriefReady** button, paste the client's message and press **Check this message**.

### If something goes wrong

| What you see | What to do |
|---|---|
| `npm` or `node` is not recognized | Install Node.js (Step 1), then open a new terminal. |
| Red error `Cannot find type definition file for 'node'` in VS Code | Run `npm install`, then in VS Code press Ctrl+Shift+P and run **TypeScript: Restart TS Server**. |
| Port 3000 is busy | `npm run dev -- -p 3001` and open that address (Google sign-in then needs that address as a redirect URI too). |
| Banner says "built-in scanner only" | The AI settings are missing or wrong. Check `.env.local` and `/api/health`. |
| "Sign-in isn't set up on this server yet" | In production mode set `AUTH_SECRET` (see Step 6). |
| Google button says it is not set up | Set both Google variables and the redirect URI, then restart. |
| "Create link" says answer links are off | Set `DATABASE_URL` (Step 6). |
| `npm run dev:db` says the port is in use | Another copy is already running; stop it or reuse it. It accepts one connection at a time. |
| Build fails on TypeScript | Run `npm install -D typescript@5`, then build again. |

---

## Tests

```bash
npm test             # 276 automated tests (about 2 minutes)
npm run typecheck    # TypeScript
npm run e2e          # browser journeys (needs Python: pip install playwright, then playwright install chromium)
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

For the folder map, where data is stored and what to edit to change things, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Deploy to Vercel

1. Push the repo to GitHub. In Vercel choose **Add New → Project**, import the repo (framework: Next.js; no build settings needed) but **do not deploy yet**.
2. Open **Environment Variables** and add, for Production:
   - `AUTH_SECRET` (required: any random string of 16+ characters)
   - `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` (the AI)
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (optional, for Google sign-in)
3. Press **Deploy**.
4. Go to **Storage → Create Database → Neon** and connect it to the project. Vercel adds `DATABASE_URL` for you. The tables are created automatically on first use.
5. **Redeploy** (Deployments → the latest → Redeploy) so the new variables take effect.
6. Open `https://YOUR-APP.vercel.app/api/health`. A healthy deployment shows `"db":"connected"`, `"llm":"configured"` and `"answerLinks":true`.
7. If you use Google sign-in, add `https://YOUR-APP.vercel.app/api/auth/google/callback` to the OAuth client's redirect URIs.
8. The extension's default address is the live app named in `extension/src/config.ts` and `extension/manifest.json`. If you deploy your own copy, change both, run `npm run build:extension` and commit `public/briefready-extension.zip`.

---

## Known limits (honest list)

- The extension is **paste-based by design** (you paste the client's message; it never reads the page) and is not in the Chrome Web Store yet, so it loads unpacked.
- The panel keeps **one lock per site**, not one per conversation. Press **Start over** when you switch client.
- No PDF or audio upload. Live Gmail, Slack, Notion, Jira and Linear connections are not built; exports are files.
- Company names are not masked from the AI; only emails and phone numbers are.
- Briefs follow a **Google** user to other devices. The demo account is shared, so its briefs stay in the browser they were made in.
- The demo mailbox and chat are practice apps with made-up data. Nothing you send there leaves the page.

More in [ROADMAP.md](ROADMAP.md).

## Team

M. Sri Kruthi (tech lead, backend and AI pipeline) and A. Ranvitha Reddy (frontend, product and testing).
