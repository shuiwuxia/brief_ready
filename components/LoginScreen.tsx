"use client";
import { useState } from "react";
import { DEMO_EMAIL, DEMO_PASSWORD } from "../lib/demoCredentials";

const MESSAGES: Record<string, string> = {
  "google-not-set-up": "Sign in with Google isn't set up on this server yet. You can still use the demo account.",
  cancelled: "Google sign-in was cancelled. You can try again or use the demo account.",
  failed: "Google sign-in didn't work. Please try again or use the demo account.",
  "no-secret": "Sign-in isn't fully set up on this server yet (AUTH_SECRET is missing).",
};

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

export function LoginScreen({ notice }: { notice?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState(DEMO_EMAIL);
  const [password, setPassword] = useState(DEMO_PASSWORD);

  async function demo(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/auth/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !j?.ok) { setError(j?.error ?? "Couldn't start the demo. Please try again."); setBusy(false); return; }
      window.location.href = "/";
    } catch {
      setError("Couldn't reach the server. Check your connection and try again."); setBusy(false);
    }
  }

  const shown = error ?? (notice ? MESSAGES[notice] : undefined);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-ink">BriefReady</h1>
        <p className="mt-2 text-[15px] text-soft">Know what&apos;s agreed before you quote.</p>
      </div>
      <div className="mt-8 rounded-3xl border border-line bg-white p-6 shadow-[0_1px_2px_rgba(31,36,48,0.04)]">
        <a href="/api/auth/google"
          className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-line-strong bg-white text-[15px] font-medium text-ink hover:bg-bubble focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <GoogleG /> Sign in with Google
        </a>
        <div className="my-5 flex items-center gap-3 text-xs text-faint" aria-hidden="true"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
        <form onSubmit={demo} aria-label="Demo account sign-in">
          <p className="mb-2 text-sm font-semibold text-ink">Demo account</p>
          <div className="rounded-2xl bg-bubble p-3 text-sm text-ink">
            <p>Email: <b className="select-all">{DEMO_EMAIL}</b></p>
            <p>Password: <b className="select-all">{DEMO_PASSWORD}</b></p>
          </div>
          <div className="mt-3 space-y-2">
            <label className="block text-xs font-medium text-soft" htmlFor="demo-email">Email</label>
            <input id="demo-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
              className="h-11 w-full rounded-xl border border-line-strong px-3 text-[15px] focus:outline-none focus:ring-2 focus:ring-accent/30" />
            <label className="block text-xs font-medium text-soft" htmlFor="demo-password">Password</label>
            <input id="demo-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="h-11 w-full rounded-xl border border-line-strong px-3 text-[15px] focus:outline-none focus:ring-2 focus:ring-accent/30" />
          </div>
          <button type="submit" disabled={busy}
            className="mt-3 h-12 w-full rounded-xl bg-ink text-[15px] font-medium text-white hover:bg-ink/85 disabled:opacity-60">
            {busy ? "Opening the demo…" : "Use the demo account"}
          </button>
        </form>
        <p className="mt-3 text-center text-xs text-soft">Already filled in for you. The demo account also gives you a practice mailbox and chat to try the browser extension on.</p>
        {shown && <p role="alert" className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-must">{shown}</p>}
      </div>
      <p className="mt-6 text-center text-xs text-faint">Demo briefs are saved only in this browser. Google users' briefs follow them to other devices.</p>
    </main>
  );
}
