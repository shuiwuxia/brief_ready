"use client";
import { useState } from "react";
import { Button } from "./ui";

/** Inline form for "Mark confirmed": the person writes what the client actually agreed. */
export function ConfirmForm({ initial, placeholder, onSave, onCancel }: {
  initial: string; placeholder: string; onSave: (note: string) => void; onCancel: () => void;
}) {
  const [note, setNote] = useState(initial);
  const [error, setError] = useState(false);
  return (
    <form className="mt-3 rounded-2xl border border-ok-line bg-ok-bg/60 p-3"
      onSubmit={(e) => { e.preventDefault(); if (note.trim() === "") { setError(true); return; } onSave(note.trim()); }}>
      <label className="text-xs font-semibold text-ok-fg" htmlFor="confirm-note">What did the client confirm?</label>
      <input id="confirm-note" autoFocus value={note} maxLength={300} placeholder={placeholder}
        onChange={(e) => { setNote(e.target.value); setError(false); }}
        className="mt-1 w-full rounded-xl border border-ok-line bg-white px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15" />
      {error && <p role="alert" className="mt-1 text-xs text-must">Write what was agreed, so it can go in the brief.</p>}
      <p className="mt-1 text-xs text-ok-fg/80">This goes into the brief marked &ldquo;confirmed by you&rdquo;.</p>
      <div className="mt-2 flex gap-2">
        <Button type="submit" size="sm" variant="primary" icon="check">Save</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

const EXAMPLES: Record<string, string> = {
  budget: "$5,000 agreed on a call",
  deadline: "Launch on 15 May 2027",
  "decision-maker": "Maria (the owner) signs off",
  "scope-boundary": "Booking and payments only, no shop",
  platform: "Web, works on phones",
  "user-roles": "Customers and staff",
  auth: "Email and password login",
  payments: "Stripe, card payments",
  integrations: "Google Calendar",
  content: "Client supplies all text and photos",
  "design-assets": "Client sends logo and brand colours",
  hosting: "We host on the client's domain",
  legal: "GDPR cookie notice needed",
  testing: "Client tests before launch",
  maintenance: "3 months of support",
  languages: "English only",
};

export function notePlaceholder(decisionId: string | null): string {
  return decisionId && EXAMPLES[decisionId] ? `For example: ${EXAMPLES[decisionId]}` : "For example: what the client said on the call";
}
