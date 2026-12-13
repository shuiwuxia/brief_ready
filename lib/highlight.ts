// Splits the client's text into pieces for highlighting. All positions come from Stage 3 and refer
// to the original text, so a highlight always sits on the client's exact words.
import type { AuditResult } from "../stage3/types";

export type MarkRef = { type: "item"; id: string } | { type: "vague"; index: number };
export type Tone = "confirmed" | "unclear" | "vague";

export interface Mark { key: string; start: number; end: number; tone: Tone; ref: MarkRef }
export interface Segment { start: number; end: number; text: string; marks: Mark[]; top: Mark | null }

const RANK: Record<Tone, number> = { confirmed: 0, unclear: 1, vague: 2 };

export function buildMarks(audit: AuditResult): Mark[] {
  const marks: Mark[] = [];
  for (const item of audit.items) {
    if (item.start === null || item.end === null || item.status === "missing") continue;
    marks.push({
      key: `item:${item.id}`, start: item.start, end: item.end,
      tone: item.status === "confirmed" ? "confirmed" : "unclear", ref: { type: "item", id: item.id },
    });
  }
  audit.vagueTerms.forEach((v, index) => {
    marks.push({ key: `vague:${index}`, start: v.start, end: v.end, tone: "vague", ref: { type: "vague", index } });
  });
  return marks;
}

/** Cut the text at every mark edge; each piece knows which marks cover it and which one wins. */
export function segment(text: string, marks: readonly Mark[]): Segment[] {
  const valid = marks.filter((m) => m.start >= 0 && m.end <= text.length && m.start < m.end);
  const cuts = new Set<number>([0, text.length]);
  for (const m of valid) { cuts.add(m.start); cuts.add(m.end); }
  const points = [...cuts].sort((a, b) => a - b);

  const out: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i]!;
    const end = points[i + 1]!;
    if (start === end) continue;
    const covering = valid.filter((m) => m.start <= start && m.end >= end);
    const top = [...covering].sort((a, b) => RANK[a.tone] - RANK[b.tone] || (a.end - a.start) - (b.end - b.start))[0] ?? null;
    out.push({ start, end, text: text.slice(start, end), marks: covering, top });
  }
  return out;
}

/** The mark key that starts each highlighted run, so the UI can scroll to "the" quote. */
export function firstSegmentIndex(segments: readonly Segment[], key: string): number {
  return segments.findIndex((s) => s.marks.some((m) => m.key === key));
}

/** The pieces of `segments` that fall inside [start, end), cut at the edges. */
export function clipSegments(segments: readonly Segment[], start: number, end: number): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    const a = Math.max(s.start, start);
    const b = Math.min(s.end, end);
    if (a >= b) continue;
    out.push({ ...s, start: a, end: b, text: s.text.slice(a - s.start, b - s.start) });
  }
  return out;
}
