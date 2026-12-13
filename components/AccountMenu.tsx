"use client";
import { useState } from "react";

export interface AccountUser { kind: "demo" | "google"; name: string; email?: string }

export function AccountMenu({ user }: { user: AccountUser }) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    if (busy) return;
    setBusy(true);
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch { /* the cookie may still be there; we reload anyway */ }
    window.location.href = "/";
  }
  return (
    <div className="flex items-center gap-2">
      <span className="hidden max-w-[160px] truncate rounded-full bg-bubble px-3 py-1 text-xs font-medium text-ink md:inline" title={user.email ?? user.name}>
        {user.kind === "demo" ? "Demo account" : user.name}
      </span>
      <button type="button" onClick={signOut} disabled={busy}
        className="inline-flex h-10 items-center rounded-xl px-3 text-sm font-medium text-soft hover:bg-bubble hover:text-ink disabled:opacity-60">
        {busy ? "Signing out…" : "Sign out"}
      </button>
    </div>
  );
}
