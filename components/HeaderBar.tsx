"use client";
import Link from "next/link";
import { useState } from "react";
import { SAMPLES } from "../lib/samples";
import type { Session } from "../lib/session";
import { AccountMenu, type AccountUser } from "./AccountMenu";
import { Button, Icon, useDismiss } from "./ui";

function ExamplesMenu({ onPick }: { onPick: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="relative" ref={ref}>
      <Button variant="secondary" onClick={() => setOpen((o) => !o)} ariaLabel="Examples">
        <Icon name="sparkles" className="h-4 w-4 sm:hidden" />
        <span className="hidden sm:inline">Examples</span>
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-64 rounded-2xl border border-line bg-white p-1.5 shadow-lg">
          <p className="px-3 pb-1 pt-2 text-xs text-faint">Load a sample client message</p>
          {SAMPLES.map((s) => (
            <button key={s.id} role="menuitem" type="button" onClick={() => { setOpen(false); onPick(s.text); }}
              className="block w-full rounded-xl px-3 py-2 text-left text-sm text-ink hover:bg-bubble">
              {s.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function RecentMenu({ recent, currentId, onOpen, onClear, synced }: {
  synced?: boolean; recent: Session[]; currentId: string | null; onOpen: (s: Session) => void; onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="relative" ref={ref}>
      <Button variant="secondary" onClick={() => setOpen((o) => !o)} ariaLabel="Recent briefs">
        <Icon name="clock" className="h-4 w-4 sm:hidden" />
        <span className="hidden sm:inline">Recent</span>
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-80 rounded-2xl border border-line bg-white p-1.5 shadow-lg">
          <p className="px-3 pb-1 pt-2 text-xs text-faint">{synced ? "Your recent briefs (saved on this device and your account)" : "Your recent briefs (saved in this browser only)"}</p>
          {recent.length === 0 && <p className="px-3 py-2 text-sm text-soft">Nothing saved yet.</p>}
          <div className="max-h-72 overflow-y-auto">
            {recent.map((s) => (
              <button key={s.id} role="menuitem" type="button" onClick={() => { setOpen(false); onOpen(s); }}
                className={`block w-full rounded-xl px-3 py-2 text-left hover:bg-bubble ${s.id === currentId ? "bg-bubble" : ""}`}>
                <span className="block truncate text-sm text-ink">{s.title}</span>
                <span className="block text-xs text-faint">
                  {new Date(s.updatedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  {s.replies.length > 0 && ` · ${s.replies.length} ${s.replies.length === 1 ? "reply" : "replies"}`}
                </span>
              </button>
            ))}
          </div>
          <div className="mt-1 border-t border-line pt-1">
            <button role="menuitem" type="button" onClick={() => { setOpen(false); onClear(); }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-must hover:bg-rose-50">
              <Icon name="trash" /> Clear all saved data
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function HeaderBar(props: {
  recent: Session[];
  currentId: string | null;
  onExample: (text: string) => void;
  onNew: () => void;
  onOpen: (s: Session) => void;
  onClear: () => void;
  user: AccountUser;
}) {
  return (
    <header className="sticky top-0 z-30 bg-paper/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1500px] items-center gap-3 px-4 sm:px-6">
        <button type="button" onClick={props.onNew} className="text-left" aria-label="BriefReady home">
          <span className="block text-xl font-semibold tracking-tight text-ink">BriefReady</span>
        </button>
        <nav className="ml-auto flex items-center gap-2">
          <Link href="/extension" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line-strong bg-white px-4 text-sm font-medium text-ink transition-colors hover:bg-bubble focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <Icon name="mail" className="h-4 w-4 sm:hidden" aria-hidden="true" /><span className="hidden sm:inline">Email &amp; chat</span><span className="sr-only sm:hidden">Email and chat</span>
          </Link>
          <ExamplesMenu onPick={props.onExample} />
          <RecentMenu recent={props.recent} currentId={props.currentId} onOpen={props.onOpen} onClear={props.onClear} synced={props.user.kind === "google"} />
          <Button variant="dark" icon="plus" onClick={props.onNew} ariaLabel="New request"><span className="hidden sm:inline">New</span></Button>
          <AccountMenu user={props.user} />
        </nav>
      </div>
    </header>
  );
}
