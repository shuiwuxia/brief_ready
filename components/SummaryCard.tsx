"use client";
import type { Readiness } from "../stage3/types";
import { summaryText } from "../lib/labels";
import { Button } from "./ui";

const TONE = {
  red: { stroke: "#e11d48", text: "text-must" },
  amber: { stroke: "#d97706", text: "text-ask-fg" },
  green: { stroke: "#0f9f6e", text: "text-ok-fg" },
} as const;

export function ReadinessRing({ score, tone, size = 72 }: { score: number; tone: keyof typeof TONE; size?: number }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score));
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" className="shrink-0" aria-hidden="true">
      <circle cx="36" cy="36" r={r} fill="none" strokeWidth="7" stroke="#ece7df" />
      <circle cx="36" cy="36" r={r} fill="none" strokeWidth="7" strokeLinecap="round" stroke={TONE[tone].stroke}
        strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} transform="rotate(-90 36 36)"
        style={{ transition: "stroke-dashoffset 700ms ease" }} />
      <text x="36" y="36" textAnchor="middle" dominantBaseline="central" fill="#1f2430" fontSize="20" fontWeight="600">{pct}</text>
    </svg>
  );
}

/** Top of the results: the score, what it means, and the one next step. */
export function SummaryCard({ readiness, questionCount, onSend, onBrief }: {
  readiness: Readiness; questionCount: number; onSend: () => void; onBrief: () => void;
}) {
  const t = summaryText(readiness);
  return (
    <section aria-label="Ready to quote?" className="flex flex-col gap-4 rounded-3xl border border-line bg-white p-5 sm:flex-row sm:items-center">
      <div className="flex flex-1 items-center gap-4" role="img" aria-label={`Ready to quote: ${readiness.score} out of 100. ${t.title}. ${t.sentence}`}>
        <ReadinessRing score={readiness.score} tone={t.tone} />
        <div className="min-w-0">
          <p className="text-xl font-semibold tracking-tight text-ink">{t.title}</p>
          <p className="mt-0.5 text-[15px] leading-snug text-soft">{t.sentence}</p>
        </div>
      </div>
      {questionCount > 0 ? (
        <Button variant="primary" icon="mail" onClick={onSend} className="h-12 shrink-0 px-5 text-[15px]">
          Send {questionCount} {questionCount === 1 ? "question" : "questions"}
        </Button>
      ) : (
        <Button variant="primary" icon="doc" onClick={onBrief} className="h-12 shrink-0 px-5 text-[15px]">View the brief</Button>
      )}
    </section>
  );
}
