"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AuditApiResponse } from "../app/api/audit/handler";
import { inactiveConfirmations, targetKey } from "../stage3/confirmations";
import { decisionLabel } from "../lib/format";
import type { ClientQuestion, ConfirmationTarget } from "../stage3/types";
import type { MarkRef } from "../lib/highlight";
import {
  computeAudit, fullText, makeTitle, newId, orphanedEdits, threadParts, todayLabel, type AnswerLinkRef, type Session,
} from "../lib/session";
import { replyFromAnswers } from "../lib/answerReply";
import { createAnswerLink, getHealth, getOwnerResult, revokeAnswerLink } from "../lib/linkClient";
import { requestAudit } from "../lib/auditClient";
import { requestScopeCheck } from "../lib/scopeClient";
import { lockFromAudit } from "../scope/lock";
import { clearAllData, forgetCurrent, loadCurrentSession, loadSessions, mergeSessions, saveSession } from "../lib/storage";
import { clearBriefsOnAccount, pullBriefs, pushBrief } from "../lib/briefsClient";
import { AuditBoard } from "./AuditBoard";
import { BriefView } from "./BriefView";
import { ConversationThread, Legend, MAX_CHARS, MessageInput, ReplyDrawer } from "./EvidencePane";
import { HeaderBar } from "./HeaderBar";
import type { AccountUser } from "./AccountMenu";
import { SAMPLES } from "../lib/samples";
import { QuestionsView } from "./QuestionsView";
import { ScopePanel } from "./ScopePanel";
import { SummaryCard } from "./SummaryCard";
import { Button, Icon, Toast, copyText, useToast, type IconName } from "./ui";

type Tab = "found" | "brief" | "questions" | "changes";

const callApi = requestAudit;

// ---------------------------------------------------------------------------
// First screen pieces
// ---------------------------------------------------------------------------
const STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: "doc", title: "Paste the message", text: "An email, Slack thread or WhatsApp chat, exactly as written." },
  { icon: "shield", title: "We check every point", text: "The AI reads it; our code keeps only what the client really wrote." },
  { icon: "message", title: "Send questions, keep the brief", text: "Ready-made questions, and a brief with only confirmed details." },
];

function HowItWorks() {
  return (
    <ol className="grid gap-3 sm:grid-cols-3">
      {STEPS.map((s, i) => (
        <li key={s.title} className="rounded-2xl border border-line bg-white/70 p-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent"><Icon name={s.icon} /></span>
          <p className="mt-3 text-sm font-semibold text-ink">{i + 1}. {s.title}</p>
          <p className="mt-0.5 text-sm text-soft">{s.text}</p>
        </li>
      ))}
    </ol>
  );
}

function RecentList({ recent, onOpen }: { recent: Session[]; onOpen: (s: Session) => void }) {
  if (recent.length === 0) return null;
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-ink">Your recent briefs</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
        {recent.slice(0, 5).map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onOpen(s)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-bubble">
              <span className="truncate text-sm text-ink">{s.title}</span>
              <span className="shrink-0 text-xs text-faint">{new Date(s.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const LOADING_STEPS = ["Reading the message", "Checking every point against the client's words", "Building your brief and questions"];

function Loading() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, LOADING_STEPS.length - 1)), 2500);
    return () => clearInterval(t);
  }, []);
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center py-10 text-center">
      <span className="h-10 w-10 animate-spin rounded-full border-4 border-line border-t-accent" aria-hidden="true" />
      <p className="mt-4 text-lg font-semibold text-ink">Checking the request…</p>
      <ol className="mt-4 space-y-2 text-left text-sm">
        {LOADING_STEPS.map((s, i) => (
          <li key={s} className={`flex items-center gap-2 ${i < step ? "text-ok-fg" : i === step ? "text-ink" : "text-faint"}`}>
            <Icon name={i < step ? "check" : "minus"} className="h-4 w-4" /> {s}
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs text-faint">This usually takes 5 to 15 seconds.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------
export default function BriefReadyApp({ user }: { user: AccountUser }) {
  const [session, setSession] = useState<Session | null>(null);
  const [recent, setRecent] = useState<Session[]>([]);
  const [view, setView] = useState<"input" | "results">("input");
  const [editingFrom, setEditingFrom] = useState<Session | null>(null);
  const [draft, setDraft] = useState("");
  const [maskPII, setMaskPII] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("found");
  const [selected, setSelected] = useState<MarkRef | null>(null);
  const [scrollTranscript, setScrollTranscript] = useState(0);
  const [scrollBoard, setScrollBoard] = useState(0);
  const { toast, show } = useToast();
  const [linkFeature, setLinkFeature] = useState<"checking" | "on" | "off">("checking");
  const [creatingLink, setCreatingLink] = useState(false);
  const [checkingLink, setCheckingLink] = useState(false);
  const [checkingScope, setCheckingScope] = useState(false);
  const scopeBusy = useRef(false);
  const latest = useRef<Session | null>(null);
  const creatingRef = useRef(false);
  const applyingFor = useRef<string | null>(null);
  const pollRef = useRef<(sid: string, link: AnswerLinkRef) => Promise<void>>(async () => {});
  const resultsPane = useRef<HTMLElement | null>(null);
  const openTab = (t: Tab) => { setTab(t); resultsPane.current?.scrollTo({ top: 0 }); };

  latest.current = session;
  const audit = useMemo(() => (session ? computeAudit(session) : null), [session]);
  const text = session ? fullText(session) : "";

  useEffect(() => {
    setRecent(loadSessions());
    const current = loadCurrentSession();
    if (current) { setSession(current); setMaskPII(current.maskPII); setView("results"); }
    void getHealth().then((r) => setLinkFeature(r.ok && r.features.answerLinks ? "on" : "off"));
    // Signed in with Google: bring in the briefs saved on the account (the newer copy wins).
    if (user.kind === "google") {
      void pullBriefs().then(async (remote) => {
        if (!remote) return;
        const merged = mergeSessions(remote);
        setRecent(merged);
        const now = latest.current;
        const newer = now ? merged.find((x) => x.id === now.id && x.updatedAt > now.updatedAt) : undefined;
        if (newer) setSession(newer);
        // Anything this device has that the account lacks (or has older) goes up too.
        const known = new Map(remote.map((r) => [r.id, r.updatedAt]));
        for (const mine of loadSessions()) if ((known.get(mine.id) ?? -1) < mine.updatedAt) await pushBrief(mine);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the account copy up to date shortly after each change (Google users only).
  useEffect(() => {
    if (user.kind !== "google" || !session) return;
    const t = setTimeout(() => { void pushBrief(session); }, 1200);
    return () => clearTimeout(t);
  }, [session, user.kind]);

  const persist = (next: Session) => {
    setSession(next);
    if (!saveSession(next)) show("Couldn't save in this browser. Your work is still on screen.");
    setRecent(loadSessions());
  };
  const update = (fn: (s: Session) => Session) => { if (session) persist({ ...fn(session), updatedAt: Date.now() }); };

  // ---- checking -----------------------------------------------------------
  async function check(override?: string) {
    if (busy) return; // the same action twice must not start two checks
    const body = override ?? draft;
    setBusy(true); setError(null);
    const res = await callApi(body, maskPII);
    setBusy(false);
    if (!res.ok) { setError(res.error); return; }
    const now = Date.now();
    const prev = editingFrom;
    persist({
      version: 1, id: prev?.id ?? newId(), title: makeTitle(body), createdAt: prev?.createdAt ?? now, updatedAt: now,
      message: body, replies: [], maskPII, mode: res.mode, notice: res.notice, hidden: res.hidden,
      extraction: res.extraction, preScan: res.preScan,
      confirmations: prev?.confirmations ?? [], briefEdits: prev?.briefEdits ?? {},
      checklistDone: prev?.checklistDone ?? {}, excludedQuestions: prev?.excludedQuestions ?? [],
      scope: prev?.scope,
    });
    setEditingFrom(null); setView("results"); setTab("found"); setSelected(null);
  }

  /** Re-run the model on the same session, e.g. with a new reply or after a failure. Returns true on success. */
  async function rerun(
    replies: Session["replies"], successMessage: (before: number, after: number) => string,
    patch?: (s: Session) => Session,
  ): Promise<boolean> {
    if (!session || !audit) return false;
    const joined = fullText({ message: session.message, replies });
    if (joined.length > MAX_CHARS) { show("The message and replies are too long together. Start a new request with the latest part."); return false; }
    setBusy(true);
    const res = await callApi(joined, session.maskPII);
    setBusy(false);
    if (!res.ok) { show(res.error); return false; }
    // Build on the newest saved state, in case the user changed something while we waited.
    const base = latest.current && latest.current.id === session.id ? latest.current : session;
    let next: Session = {
      ...base, replies, updatedAt: Date.now(), mode: res.mode, notice: res.notice, hidden: res.hidden,
      extraction: res.extraction, preScan: res.preScan,
    };
    if (patch) next = patch(next);
    persist(next);
    const after = computeAudit(next);
    const orphans = orphanedEdits(next, after);
    const wasInactive = new Set(inactiveConfirmations(session.confirmations, audit.items).map((c) => targetKey(c.target)));
    const replaced = inactiveConfirmations(next.confirmations, after.items)
      .filter((c) => !wasInactive.has(targetKey(c.target)) && c.target.kind === "decision")
      .map((c) => (c.target.kind === "decision" ? decisionLabel(c.target.decisionId) : ""));
    setSelected(null);
    show(successMessage(audit.readiness.score, after.readiness.score)
      + (replaced.length > 0 ? ` The client now states ${replaced.join(" and ")} in writing, so that replaces your earlier note.` : "")
      + (orphans > 0 ? ` ${orphans} of your edits no longer match a point and were set aside.` : ""));
    return true;
  }

  const addReply = async (reply: string) => {
    if (!session) return false;
    const hadLock = Boolean(session.scope);
    const ok = await rerun(
      [...session.replies, { label: todayLabel(), text: reply }],
      (a, b) => `Reply added. Ready-to-quote score: ${a} → ${b}.`,
    );
    // With a locked scope, every new client reply is also compared with what was agreed.
    if (ok && hadLock) void runScopeCheck(reply, true);
    return ok;
  };
  const retry = () => session && rerun(session.replies, (_a, b) => `Checked again. Ready-to-quote score: ${b}.`);

  // ---- client answer link --------------------------------------------------
  const patchLink = (sid: string, patch: Partial<AnswerLinkRef>) => {
    const cur = latest.current;
    if (!cur || cur.id !== sid || !cur.answerLink) return;
    persist({ ...cur, answerLink: { ...cur.answerLink, ...patch }, updatedAt: Date.now() });
  };

  pollRef.current = async (sid, link) => {
    const r = await getOwnerResult(link.id, link.ownerKey);
    if (!r.ok) {
      if (r.status === 404) patchLink(sid, { status: "expired" }); // the link no longer exists on the server
      return; // a network blip: try again on the next check
    }
    if (r.status === "answered") patchLink(sid, { status: "answered", answers: r.answers.map((a) => ({ label: a.label, display: a.display })) });
    else if (r.status !== "open") patchLink(sid, { status: r.status });
  };

  // Look for the client's answers while a link is open (every few seconds, and when the tab comes back).
  const openLinkId = session?.answerLink?.status === "open" ? session.answerLink.id : null;
  useEffect(() => {
    const cur = latest.current;
    if (!cur || !openLinkId || !cur.answerLink) return;
    const sid = cur.id; const link = cur.answerLink;
    let stopped = false; let inflight = false;
    const tick = async () => {
      if (stopped || inflight || document.hidden) return;
      inflight = true;
      try { await pollRef.current(sid, link); } finally { inflight = false; }
    };
    void tick();
    const timer = setInterval(() => void tick(), 8000);
    const onVisible = () => { if (!document.hidden) void tick(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [openLinkId]);

  async function applyAnswers() {
    const s = latest.current; const link = s?.answerLink;
    if (!s || !link?.answers?.length) return;
    if (s.replies.some((r) => r.linkId === link.id)) { patchLink(s.id, { applied: true }); return; } // already added (e.g. in another tab)
    const reply = { label: `${todayLabel()}, answer link`, text: replyFromAnswers(link.answers), linkId: link.id };
    const ok = await rerun(
      [...s.replies, reply],
      (a, b) => `Your client answered. Ready-to-quote score: ${a} → ${b}.`,
      (n) => ({ ...n, answerLink: n.answerLink ? { ...n.answerLink, applied: true, applyFailed: false } : n.answerLink }),
    );
    if (!ok) patchLink(s.id, { applyFailed: true });
  }

  // Add the answers to the conversation once, as soon as they arrive.
  const pending = session?.answerLink;
  useEffect(() => {
    if (!pending || pending.status !== "answered" || pending.applied || pending.applyFailed || busy || !pending.answers?.length) return;
    if (applyingFor.current === pending.id) return;
    applyingFor.current = pending.id;
    void applyAnswers().finally(() => { applyingFor.current = null; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.id, pending?.status, pending?.applied, pending?.applyFailed, busy]);

  async function createLink(chosen: ClientQuestion[], from: string) {
    if (!session || creatingRef.current) return;
    if (session.answerLink?.status === "open") { show("You already have an open link for this request."); return; }
    creatingRef.current = true; setCreatingLink(true);
    const r = await createAnswerLink(from, chosen.map((q) => ({ id: q.id, text: q.text, decisionId: q.decisionId })));
    creatingRef.current = false; setCreatingLink(false);
    if (!r.ok) { show(r.error); if (r.code === "no-db") setLinkFeature("off"); return; }
    const cur = latest.current;
    if (!cur || cur.id !== session.id) return;
    persist({ ...cur, answerLink: { id: r.id, ownerKey: r.ownerKey, createdAt: Date.now(), expiresAt: r.expiresAt, status: "open" }, updatedAt: Date.now() });
    show("Link created. Copy it and send it to your client.");
  }
  const copyLink = async (url: string) => show((await copyText(url)) ? "Link copied. Paste it into your email or chat." : "Couldn't copy. Select the link and copy it yourself.");
  async function cancelLink() {
    const link = session?.answerLink;
    if (!session || !link || !window.confirm("Cancel this link? Your client won't be able to open it any more.")) return;
    const r = await revokeAnswerLink(link.id, link.ownerKey);
    if (!r.ok && r.status !== 404) { show(r.error); return; }
    patchLink(session.id, { status: "revoked" });
    show("Link cancelled.");
  }
  async function checkLinkNow() {
    const link = session?.answerLink;
    if (!session || !link || checkingLink) return;
    setCheckingLink(true);
    await pollRef.current(session.id, link);
    setCheckingLink(false);
    if (latest.current?.answerLink?.status === "open") show("No answers yet. We'll add them here as soon as your client sends them.");
  }
  const retryApply = () => { if (session) { applyingFor.current = null; patchLink(session.id, { applyFailed: false }); } };
  const newLink = () => {
    const cur = latest.current;
    if (cur) persist({ ...cur, answerLink: undefined, updatedAt: Date.now() });
  };

  // ---- scope-creep alarm ---------------------------------------------------
  function lockScope() {
    const s = latest.current;
    if (!s) return;
    if (s.scope && !window.confirm("Lock again? The agreed scope is replaced by what is confirmed now, and earlier checks are cleared.")) return;
    const made = lockFromAudit(computeAudit(s), s.preScan);
    if (!made.ok) { show(made.error); return; }
    persist({ ...s, scope: { lock: made.lock, checks: [] }, updatedAt: Date.now() });
    setTab("changes");
    show(`Scope locked: ${made.lock.points.length} agreed ${made.lock.points.length === 1 ? "point" : "points"}.`);
  }
  function removeScope() {
    const s = latest.current;
    if (!s?.scope || !window.confirm("Remove the locked scope and all checked messages?")) return;
    const { scope: _gone, ...rest } = s;
    void _gone;
    persist({ ...rest, updatedAt: Date.now() });
    show("Locked scope removed.");
  }
  async function runScopeCheck(message: string, auto = false): Promise<boolean> {
    const s = latest.current; const lock = s?.scope?.lock;
    if (!s || !lock || scopeBusy.current) return false;
    const text = message.trim();
    if (text === "") { show("Paste the client's new message first."); return false; }
    scopeBusy.current = true; setCheckingScope(true);
    const res = await requestScopeCheck(lock, text, s.maskPII);
    scopeBusy.current = false; setCheckingScope(false);
    if (!res.ok) { show(auto ? `Reply added, but we couldn't check it against the agreed scope: ${res.error}` : res.error); return false; }
    const cur = latest.current;
    if (!cur || cur.id !== s.id || !cur.scope || cur.scope.lock.lockedAt !== lock.lockedAt) return false; // changed while we waited
    const entry = { id: newId(), at: Date.now(), message: text, result: { mode: res.mode, notice: res.notice, flags: res.flags, dropped: res.dropped, replies: res.replies } };
    // Checking the same message twice replaces the first result instead of piling up copies.
    const checks = [entry, ...cur.scope.checks.filter((c) => c.message.trim() !== text)].slice(0, 20);
    persist({ ...cur, scope: { ...cur.scope, checks }, updatedAt: Date.now() });
    const n = res.flags.length;
    if (auto) { if (n > 0) { setTab("changes"); show(`This reply goes beyond what was agreed (${n}). See the Changes tab.`); } }
    else show(n > 0 ? `${n} ${n === 1 ? "thing goes" : "things go"} beyond what was agreed.` : "Nothing goes beyond what was agreed.");
    return true;
  }

  // ---- navigation ---------------------------------------------------------
  const startNew = (prefill = "") => {
    setSession(null); setEditingFrom(null); setDraft(prefill); setError(null); setView("input"); setSelected(null); forgetCurrent();
  };
  const openSession = (s: Session) => {
    setSession(s); setMaskPII(s.maskPII); setEditingFrom(null); setError(null); setView("results"); setTab("found"); setSelected(null); saveSession(s);
  };
  const editMessage = () => {
    if (!session) return;
    setEditingFrom(session); setDraft(fullText(session)); setMaskPII(session.maskPII); setView("input"); setError(null);
  };
  const clearData = () => {
    if (!window.confirm(user.kind === "google" ? "Delete all saved briefs from this browser and your account? This can't be undone." : "Delete all saved briefs from this browser? This can't be undone.")) return;
    clearAllData(); setRecent([]); startNew(); show("All saved data cleared.");
    if (user.kind === "google") void clearBriefsOnAccount();
  };

  // ---- selection (both directions) ----------------------------------------
  const selectFromMessage = (ref: MarkRef) => { setSelected(ref); setTab("found"); setScrollBoard((k) => k + 1); };
  const showInMessage = (ref: MarkRef) => { setSelected(ref); setScrollTranscript((k) => k + 1); };

  // ---- the user's own work ------------------------------------------------
  const confirm = (t: ConfirmationTarget, note: string) => {
    update((s) => ({ ...s, confirmations: [...s.confirmations.filter((c) => targetKey(c.target) !== targetKey(t)), { target: t, note }] }));
    show("Confirmed. The brief and score are updated.");
  };
  const undo = (t: ConfirmationTarget) => {
    update((s) => ({ ...s, confirmations: s.confirmations.filter((c) => targetKey(c.target) !== targetKey(t)) }));
    show("Confirmation removed.");
  };
  const editLine = (key: string, value: string | null) => update((s) => {
    const briefEdits = { ...s.briefEdits };
    if (value === null) delete briefEdits[key]; else briefEdits[key] = value;
    return { ...s, briefEdits };
  });
  const toggleDone = (key: string) => update((s) => ({ ...s, checklistDone: { ...s.checklistDone, [key]: !s.checklistDone[key] } }));
  const toggleQuestion = (key: string) => update((s) => ({
    ...s, excludedQuestions: s.excludedQuestions.includes(key) ? s.excludedQuestions.filter((k) => k !== key) : [...s.excludedQuestions, key],
  }));

  const showResults = view === "results" && session !== null && audit !== null;
  const hiddenNote = session && (session.hidden.emails + session.hidden.phones > 0)
    ? `Hidden from the AI: ${[session.hidden.emails ? `${session.hidden.emails} email${session.hidden.emails > 1 ? "s" : ""}` : "", session.hidden.phones ? `${session.hidden.phones} phone number${session.hidden.phones > 1 ? "s" : ""}` : ""].filter(Boolean).join(" and ")}.`
    : null;

  const TABS: { id: Tab; label: string; badge?: number }[] = [
    { id: "found", label: "Overview" },
    { id: "brief", label: "Brief" },
    { id: "questions", label: "Questions", badge: audit?.questions.length },
    { id: "changes", label: "Changes", badge: session?.scope?.checks[0]?.result.flags.length },
  ];

  return (
    <div className="min-h-screen">
      <HeaderBar user={user} recent={recent} currentId={session?.id ?? null}
        onExample={(t) => startNew(t)} onNew={() => startNew()} onOpen={openSession} onClear={clearData} />

      {!showResults ? (
        /* ---------------- First screen: one centred card ---------------- */
        <main className="mx-auto max-w-3xl space-y-8 px-4 pb-16 pt-6 sm:pt-10">
          {!editingFrom && (
            <div className="text-center">
              <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Know what&apos;s agreed before you quote</h1>
              <p className="mx-auto mt-3 max-w-xl text-[15px] text-soft">
                Paste a client&apos;s message. See what they clearly asked for, what&apos;s vague, and what they haven&apos;t mentioned yet.
              </p>
            </div>
          )}
          <div className="rounded-3xl border border-line bg-white p-5 shadow-[0_1px_2px_rgba(31,36,48,0.04)] sm:p-7">
            {busy ? <Loading /> : (
              <MessageInput value={draft} onChange={setDraft} maskPII={maskPII} onMaskPII={setMaskPII} onSubmit={() => void check()} synced={user.kind === "google"}
                busy={busy} error={error} onCancelEdit={editingFrom ? () => { setView("results"); setEditingFrom(null); } : undefined} />
            )}
          </div>
          {!editingFrom && !busy && (
            <>
              <div className="flex flex-col items-center gap-2 text-center">
                <p className="text-sm text-soft">Just looking around? Try an example.</p>
                <Button variant="secondary" icon="check" onClick={() => { setDraft(SAMPLES[0].text); void check(SAMPLES[0].text); }}>Try the demo with an example message</Button>
              </div>
              <HowItWorks />
              <RecentList recent={recent} onOpen={openSession} />
            </>
          )}
        </main>
      ) : (
        /* ---------------- Results: conversation | summary + tabs ---------------- */
        <main className="mx-auto grid max-w-[1500px] grid-cols-1 gap-4 px-4 pb-4 sm:px-6 lg:h-[calc(100vh-4rem)] lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <section aria-label="Conversation with the client" className="flex flex-col rounded-3xl border border-line bg-white p-5 lg:overflow-y-auto">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-[15px] text-soft">Conversation with the client</h2>
              <Button size="sm" variant="ghost" icon="edit" onClick={editMessage} disabled={busy}>Edit</Button>
            </div>
            <Legend />
            <p className="mb-3 mt-1 text-xs text-faint">Click a highlight to see what we found.</p>
            <div className="flex-1">
              <ConversationThread text={text} parts={threadParts(session)} audit={audit} selected={selected}
                scrollKey={scrollTranscript} onSelect={selectFromMessage} />
            </div>
            {hiddenNote && <p className="mt-4 flex items-center gap-1.5 text-xs text-faint"><Icon name="lock" className="h-3.5 w-3.5" /> {hiddenNote}</p>}
            <div className="sticky bottom-0 mt-4 bg-white pt-2"><ReplyDrawer onSubmit={addReply} busy={busy} /></div>
          </section>

          <section ref={resultsPane} aria-label="Results" className="space-y-4 lg:overflow-y-auto lg:pr-1">
            <SummaryCard readiness={audit.readiness} questionCount={audit.questions.length}
              onSend={() => openTab("questions")} onBrief={() => openTab("brief")} />

            {busy && (
              <p role="status" className="flex items-center gap-2 rounded-2xl bg-bubble p-3 text-sm text-ink">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden="true" /> Checking again with the latest text…
              </p>
            )}
            {session.mode === "degraded" && (
              <div role="alert" className="rounded-3xl border border-ask-line bg-ask-bg p-5">
                <p className="flex items-start gap-2 font-semibold text-ask-fg"><Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" /> The AI couldn&apos;t help this time</p>
                <p className="mt-1 text-sm text-ask-fg">{session.notice ?? "Something went wrong with the AI."} Below is what our own scanner found. Everything is marked to be confirmed.</p>
                <Button size="sm" className="mt-3" icon="clock" onClick={retry} disabled={busy}>Try again</Button>
              </div>
            )}

            <div role="tablist" aria-label="Results" className="sticky top-16 z-20 flex gap-6 border-b border-line bg-paper px-1 lg:top-0">
              {TABS.map((t) => (
                <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => openTab(t.id)}
                  className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[15px] transition-colors ${tab === t.id ? "border-ink font-medium text-ink" : "border-transparent text-faint hover:text-ink"}`}>
                  {t.label}
                  {t.badge !== undefined && t.badge > 0 && <span className="ml-1.5 text-faint">{t.badge}</span>}
                </button>
              ))}
            </div>

            {tab === "found" && (
              <AuditBoard audit={audit} selected={selected} scrollKey={scrollBoard}
                onShowItem={(id) => showInMessage({ type: "item", id })} onShowVague={(index) => showInMessage({ type: "vague", index })}
                onConfirm={confirm} onUndo={undo} />
            )}
            {tab === "brief" && !session.scope && audit.items.some((i) => i.status === "confirmed") && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white p-4">
                <Icon name="shield" className="h-5 w-5 shrink-0 text-accent" />
                <p className="min-w-[14rem] flex-1 text-sm text-soft">
                  <span className="font-medium text-ink">Agreed this with your client?</span> Lock it, and we&apos;ll warn you when a later message adds work, moves the date or changes the budget.
                </p>
                <Button size="sm" variant="primary" icon="lock" onClick={lockScope}>Lock as agreed scope</Button>
              </div>
            )}
            {tab === "brief" && (
              <BriefView audit={audit} title={session.title} edits={session.briefEdits} done={session.checklistDone}
                onEdit={editLine} onToggleDone={toggleDone} onConfirm={confirm} onNotify={show} />
            )}
            {tab === "changes" && (
              <ScopePanel ui={{
                scope: session.scope, lockable: audit.items.filter((i) => i.status === "confirmed").length, busy: checkingScope,
                latestReply: session.replies.length > 0 ? session.replies[session.replies.length - 1]!.text : null,
                onLock: lockScope, onRemove: removeScope, onCheck: (m) => runScopeCheck(m), onNotify: show,
              }} />
            )}
            {tab === "questions" && (
              <QuestionsView questions={audit.questions} excluded={session.excludedQuestions} onToggle={toggleQuestion}
                onNotify={show} title={session.title} onCreateLink={createLink}
                answerLink={{ feature: linkFeature, link: session.answerLink, creating: creatingLink, checking: checkingLink,
                  onCopy: copyLink, onCancel: cancelLink, onCheckNow: checkLinkNow, onRetryApply: retryApply, onNew: newLink }} />
            )}
          </section>
        </main>
      )}
      <Toast message={toast} />
    </div>
  );
}
