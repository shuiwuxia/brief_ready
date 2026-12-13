"use client";
// The page a client opens from an answer link. No account, no sign-in: a short form,
// one input per question, and a clear "thank you". Drafts survive a refresh.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CURRENCIES } from "../lib/answerKinds";
import { getPublicLink, submitAnswers, type PublicLink, type PublicQuestion } from "../lib/linkClient";
import { Button, Icon } from "./ui";

interface Field { text: string; date: string; amount: string; currency: string; choices: string[]; other: string; unsure: boolean }
const blank = (): Field => ({ text: "", date: "", amount: "", currency: "INR", choices: [], other: "", unsure: false });
const draftKey = (id: string) => `briefready.answer-draft.${id}`;

function todayInputValue(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

type Screen =
  | { name: "loading" }
  | { name: "problem"; message: string }
  | { name: "gone" }
  | { name: "expired" }
  | { name: "answered" }
  | { name: "thanks" }
  | { name: "form"; from: string; questions: PublicQuestion[]; expiresAt: number };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto min-h-screen max-w-xl px-4 pb-16 pt-8 sm:pt-14">
      {children}
      <p className="mt-10 text-center text-xs text-faint">Sent with BriefReady</p>
    </main>
  );
}

function Notice({ icon, title, text, tone = "plain" }: { icon: "check" | "clock" | "alert" | "lock"; title: string; text: string; tone?: "plain" | "ok" | "warn" }) {
  const cls = tone === "ok" ? "border-ok-line bg-ok-bg text-ok-fg" : tone === "warn" ? "border-ask-line bg-ask-bg text-ask-fg" : "border-line bg-white text-ink";
  return (
    <div role="status" className={`rounded-3xl border p-8 text-center ${cls}`}>
      <Icon name={icon} className="mx-auto h-8 w-8" />
      <h1 className="mt-3 text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mx-auto mt-1 max-w-sm text-[15px] opacity-90">{text}</p>
    </div>
  );
}

export default function AnswerPage({ id }: { id: string }) {
  const [screen, setScreen] = useState<Screen>({ name: "loading" });
  const [fields, setFields] = useState<Record<string, Field>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const sending = useRef(false);

  const load = useCallback(async () => {
    setScreen({ name: "loading" });
    const r = await getPublicLink(id);
    if (!r.ok) { setScreen({ name: "problem", message: r.error }); return; }
    const link = r as PublicLink;
    if (link.state === "answered") { setScreen({ name: "answered" }); return; }
    if (link.state === "expired") { setScreen({ name: "expired" }); return; }
    if (link.state === "gone") { setScreen({ name: "gone" }); return; }
    let saved: Record<string, Field> = {};
    try {
      const raw = window.localStorage.getItem(draftKey(id));
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === "object") saved = parsed as Record<string, Field>;
    } catch { /* no draft */ }
    const next: Record<string, Field> = {};
    for (const q of link.questions) next[q.id] = { ...blank(), ...(saved[q.id] ?? {}) };
    setFields(next);
    setScreen({ name: "form", from: link.from, questions: link.questions, expiresAt: link.expiresAt });
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  const setField = (qid: string, patch: Partial<Field>) => {
    setFields((prev) => {
      const next = { ...prev, [qid]: { ...(prev[qid] ?? blank()), ...patch } };
      try { window.localStorage.setItem(draftKey(id), JSON.stringify(next)); } catch { /* storage full or blocked */ }
      return next;
    });
  };

  const answeredCount = useMemo(() => {
    if (screen.name !== "form") return 0;
    return screen.questions.filter((q) => {
      const f = fields[q.id];
      if (!f) return false;
      return f.unsure || f.text.trim() !== "" || f.date !== "" || f.amount.trim() !== "" || f.choices.length > 0 || f.other.trim() !== "";
    }).length;
  }, [screen, fields]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (screen.name !== "form" || sending.current) return; // a second click or Enter does nothing
    if (answeredCount === 0) { setError("Please answer at least one question, or tick “Not sure yet”."); return; }
    sending.current = true; setSubmitting(true); setError(null);
    const payload = screen.questions.map((q) => {
      const f = fields[q.id] ?? blank();
      return { questionId: q.id, unsure: f.unsure, text: f.text, date: f.date, amount: f.amount, currency: f.currency, choices: f.choices, other: f.other };
    });
    const r = await submitAnswers(id, payload);
    setSubmitting(false);
    if (r.ok) {
      try { window.localStorage.removeItem(draftKey(id)); } catch { /* ignore */ }
      sending.current = false; setScreen({ name: "thanks" }); window.scrollTo({ top: 0 }); return;
    }
    if (r.code === "answered") { try { window.localStorage.removeItem(draftKey(id)); } catch { /* ignore */ } setScreen({ name: "answered" }); return; }
    if (r.code === "expired") { setScreen({ name: "expired" }); return; }
    if (r.code === "gone") { setScreen({ name: "gone" }); return; }
    sending.current = false;
    setError(r.error);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (screen.name === "loading") {
    return <Shell><div role="status" className="flex flex-col items-center py-24 text-soft"><span className="h-9 w-9 animate-spin rounded-full border-4 border-line border-t-accent" aria-hidden="true" /><p className="mt-4 text-sm">Loading your questions…</p></div></Shell>;
  }
  if (screen.name === "problem") {
    return <Shell><Notice icon="alert" tone="warn" title="We couldn't open this page" text={screen.message} /><div className="mt-4 text-center"><Button variant="primary" onClick={() => void load()}>Try again</Button></div></Shell>;
  }
  if (screen.name === "thanks") return <Shell><Notice icon="check" tone="ok" title="Thank you!" text="Your answers have been sent. You can close this page now." /></Shell>;
  if (screen.name === "answered") return <Shell><Notice icon="check" tone="ok" title="Already sent" text="Your answers for this link were already received. If you need to change something, please reply to the person who sent you this link." /></Shell>;
  if (screen.name === "expired") return <Shell><Notice icon="clock" title="This link has expired" text="Please ask the person who sent it to you for a new one." /></Shell>;
  if (screen.name === "gone") return <Shell><Notice icon="lock" title="This link isn't available" text="It may have been cancelled or typed incorrectly. Please ask the person who sent it to you for a new one." /></Shell>;

  const { from, questions, expiresAt } = screen;
  const today = todayInputValue();
  const input = "mt-1.5 w-full rounded-xl border border-line-strong bg-white px-3 py-2.5 text-[15px] text-ink placeholder:text-faint focus-visible:outline-2 focus-visible:outline-accent disabled:bg-bubble disabled:text-faint";

  return (
    <Shell>
      <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">A few quick questions</h1>
      <p className="mt-2 text-[15px] text-soft">
        {from ? `${from} needs` : "Your contact needs"} a few details to give you an accurate quote and timeline. Short answers are perfectly fine, and you can skip anything you don&apos;t know yet.
      </p>

      {error && (
        <p role="alert" className="mt-5 flex items-start gap-2 rounded-2xl border border-ask-line bg-ask-bg p-3 text-sm text-ask-fg">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      <form onSubmit={send} className="mt-6 space-y-4" noValidate>
        {questions.map((q, i) => {
          const f = fields[q.id] ?? blank();
          const off = f.unsure;
          const lid = `q-${q.id}`;
          return (
            <fieldset key={q.id} disabled={submitting} className="rounded-3xl border border-line bg-white p-5">
              <legend className="sr-only">Question {i + 1}</legend>
              <label htmlFor={lid} className="block text-[15px] font-medium text-ink"><span className="text-faint">{i + 1}.</span> {q.text}</label>
              {q.hint && <p className="mt-0.5 text-sm text-faint">{q.hint}</p>}

              {q.kind === "text" && (
                <textarea id={lid} rows={2} maxLength={2000} value={f.text} disabled={off} placeholder="Type your answer"
                  onChange={(e) => setField(q.id, { text: e.target.value })} className={input} />
              )}
              {q.kind === "date" && (
                <input id={lid} type="date" min={today} value={f.date} disabled={off}
                  onChange={(e) => setField(q.id, { date: e.target.value })} className={`${input} sm:w-56`} />
              )}
              {q.kind === "money" && (
                <div className="mt-1.5 flex gap-2">
                  <select aria-label="Currency" value={f.currency} disabled={off} onChange={(e) => setField(q.id, { currency: e.target.value })}
                    className="rounded-xl border border-line-strong bg-white px-2.5 py-2.5 text-[15px] focus-visible:outline-2 focus-visible:outline-accent disabled:bg-bubble">
                    {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                  </select>
                  <input id={lid} inputMode="decimal" autoComplete="off" value={f.amount} disabled={off} placeholder="For example 50000"
                    onChange={(e) => setField(q.id, { amount: e.target.value })} className={`${input} mt-0 flex-1`} />
                </div>
              )}
              {q.kind === "choice" && (
                <div id={lid} className="mt-2 space-y-1.5">
                  {(q.options ?? []).map((o) => (
                    <label key={o} className="flex cursor-pointer items-center gap-2.5 rounded-xl px-1 py-1 text-[15px] text-ink">
                      <input type="checkbox" className="h-4 w-4 accent-accent" disabled={off} checked={f.choices.includes(o)}
                        onChange={(e) => setField(q.id, { choices: e.target.checked ? [...f.choices, o] : f.choices.filter((c) => c !== o) })} />
                      {o}
                    </label>
                  ))}
                  <input aria-label="Something else" maxLength={100} value={f.other} disabled={off} placeholder="Something else? Type it here"
                    onChange={(e) => setField(q.id, { other: e.target.value })} className={input} />
                </div>
              )}

              <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-soft">
                <input type="checkbox" className="h-4 w-4 accent-accent" checked={off} onChange={(e) => setField(q.id, { unsure: e.target.checked })} />
                Not sure yet
              </label>
            </fieldset>
          );
        })}

        <div className="pt-1">
          <Button type="submit" variant="primary" disabled={submitting} className="w-full sm:w-auto">
            {submitting ? "Sending…" : "Send my answers"}
          </Button>
          <p className="mt-3 text-xs text-faint">
            {answeredCount} of {questions.length} answered. Your answers go only to the person who sent you this link. This link works until {new Date(expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.
          </p>
        </div>
      </form>
    </Shell>
  );
}
