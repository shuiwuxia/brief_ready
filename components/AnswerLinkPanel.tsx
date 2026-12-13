"use client";
// The "send one link instead of an email" card on the Questions tab.
import { useEffect, useState } from "react";
import type { AnswerLinkRef } from "../lib/session";
import { Button, Icon } from "./ui";

export interface AnswerLinkUi {
  feature: "checking" | "on" | "off";
  link?: AnswerLinkRef;
  creating: boolean;
  checking: boolean;
  onCreate: (from: string) => void;
  onCopy: (url: string) => void;
  onCancel: () => void;
  onCheckNow: () => void;
  onRetryApply: () => void;
  onNew: () => void;
}

const FROM_KEY = "briefready.fromName";
const shortDate = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function AnswerLinkPanel({ ui, chosenCount }: { ui: AnswerLinkUi; chosenCount: number }) {
  const [from, setFrom] = useState("");
  useEffect(() => { try { setFrom(window.localStorage.getItem(FROM_KEY) ?? ""); } catch { /* ignore */ } }, []);
  const remember = (v: string) => { setFrom(v); try { window.localStorage.setItem(FROM_KEY, v); } catch { /* ignore */ } };
  const { link } = ui;
  const url = link && typeof window !== "undefined" ? `${window.location.origin}/a/${link.id}` : "";

  const Card = ({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "ok" | "warn" }) => (
    <section aria-labelledby="alink" className={`rounded-3xl border p-5 ${tone === "ok" ? "border-ok-line bg-ok-bg" : tone === "warn" ? "border-ask-line bg-ask-bg" : "border-line bg-white"}`}>
      {children}
    </section>
  );

  if (ui.feature === "checking") return null;
  if (ui.feature === "off") {
    return (
      <Card>
        <h2 id="alink" className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Icon name="message" /> Answer link</h2>
        <p className="mt-1 text-sm text-soft">Not switched on for this site yet. Copy the email below instead, or ask whoever set up this site to connect its database.</p>
      </Card>
    );
  }

  if (link?.status === "answered") {
    return (
      <Card tone={link.applied ? "ok" : "warn"}>
        <h2 id="alink" className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Icon name="check" /> Your client answered</h2>
        {link.applied ? (
          <p className="mt-1 text-sm text-ok-fg">Their answers were added to the conversation and the brief was re-checked. Look at the Overview and Brief tabs.</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-ask-fg">
              {link.applyFailed ? "We received their answers but couldn't re-check the brief yet." : "Adding their answers to the conversation…"}
            </p>
            {link.applyFailed && <Button size="sm" className="mt-3" variant="primary" icon="clock" onClick={ui.onRetryApply}>Add answers and re-check</Button>}
          </>
        )}
        <div className="mt-3"><Button size="sm" variant="ghost" icon="plus" onClick={ui.onNew}>Create another link</Button></div>
      </Card>
    );
  }

  if (link?.status === "open") {
    return (
      <Card>
        <h2 id="alink" className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Icon name="message" /> Your answer link is ready</h2>
        <p className="mt-1 text-sm text-soft">Send this to your client. They answer on one simple page, and you&apos;ll see their answers here automatically.</p>
        <div className="mt-3 flex gap-2">
          <input readOnly aria-label="Answer link" value={url} onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded-xl border border-line-strong bg-paper px-3 py-2 text-sm text-ink" />
          <Button variant="primary" icon="copy" onClick={() => ui.onCopy(url)}>Copy</Button>
        </div>
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-soft">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden="true" /> Waiting for your client…</span>
          <span className="text-faint">Works until {shortDate(link.expiresAt)}</span>
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" icon="clock" onClick={ui.onCheckNow} disabled={ui.checking}>{ui.checking ? "Checking…" : "Check now"}</Button>
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-medium text-soft hover:bg-bubble hover:text-ink"><Icon name="eye" className="h-3.5 w-3.5" /> See what your client sees</a>
          <Button size="sm" variant="danger" icon="x" onClick={ui.onCancel}>Cancel link</Button>
        </div>
      </Card>
    );
  }

  const ended = link ? (link.status === "expired" ? "The last link expired." : "The last link was cancelled.") : null;
  return (
    <Card>
      <h2 id="alink" className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Icon name="message" /> Or send one link instead of an email</h2>
      <p className="mt-1 text-sm text-soft">Your client opens a simple page, answers the questions you ticked, and their answers come straight back here. The brief updates by itself.</p>
      {ended && <p className="mt-1 text-sm text-ask-fg">{ended}</p>}
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block min-w-[200px] flex-1 text-sm text-soft">
          Your name (shown to your client, optional)
          <input value={from} maxLength={60} onChange={(e) => remember(e.target.value)} placeholder="For example Asha"
            className="mt-1 w-full rounded-xl border border-line-strong bg-white px-3 py-2 text-sm text-ink placeholder:text-faint" />
        </label>
        <Button variant="primary" icon="plus" disabled={ui.creating || chosenCount === 0} onClick={() => ui.onCreate(from)}>
          {ui.creating ? "Creating…" : `Create link for ${chosenCount} question${chosenCount === 1 ? "" : "s"}`}
        </Button>
      </div>
      {chosenCount === 0 && <p className="mt-2 text-xs text-faint">Tick at least one question first.</p>}
    </Card>
  );
}
