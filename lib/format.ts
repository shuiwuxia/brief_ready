// Text the user copies or downloads: questions for the client, and the brief as Markdown.
import { STANDARD_DECISIONS } from "../stage3/constants";
import type { AuditResult, ClientQuestion, VerifiedItem } from "../stage3/types";
import { PRIORITY } from "./labels";
import { itemKey } from "./session";

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function questionsForEmail(questions: readonly ClientQuestion[]): string {
  if (questions.length === 0) return "";
  const list = questions.map((q, i) => `${i + 1}. ${oneLine(q.text)}`).join("\n");
  return [
    "Hi,",
    "",
    "Thanks for getting in touch. Before I can give you an accurate quote and timeline, could you help me with a few questions?",
    "",
    list,
    "",
    "Short answers are perfectly fine. Thanks!",
  ].join("\n");
}

export function questionsForSlack(questions: readonly ClientQuestion[]): string {
  if (questions.length === 0) return "";
  const blockers = questions.filter((q) => q.priority === "blocker");
  const rest = questions.filter((q) => q.priority !== "blocker");
  const lines = ["Thanks! A few quick questions so I can scope this properly:"];
  if (blockers.length) lines.push(...blockers.map((q, i) => `${i + 1}. ${oneLine(q.text)}`));
  if (rest.length) {
    if (blockers.length) lines.push("", "And if you know already:");
    lines.push(...rest.map((q, i) => `${blockers.length + i + 1}. ${oneLine(q.text)}`));
  }
  return lines.join("\n");
}

export function mailtoLink(subject: string, body: string): string {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** The text shown for a brief line: the user's edit if any, else the statement. */
export function briefLineText(item: VerifiedItem, edits: Readonly<Record<string, string>>): string {
  return edits[itemKey(item)] ?? item.statement;
}

/** Same structure as Stage 3's brief Markdown, with the user's edits and checklist ticks applied. */
export function briefMarkdown(
  audit: AuditResult,
  edits: Readonly<Record<string, string>>,
  done: Readonly<Record<string, boolean>>,
  title = "Project brief",
): string {
  const byId = new Map(audit.items.map((i) => [i.id, i]));
  const out: string[] = [`# ${oneLine(title)}`, "", "_This brief contains only details the client has confirmed. Everything else is marked to be confirmed._"];

  for (const section of audit.brief.sections) {
    out.push("", `## ${section.title}`);
    if (section.toBeConfirmed) { out.push("- To be confirmed"); continue; }
    for (const b of section.bullets) {
      const item = byId.get(b.itemId);
      const text = oneLine(item ? briefLineText(item, edits) : b.text);
      out.push(b.byUser ? `- ${text}  _(confirmed by you)_` : `- ${text}  _(client wrote: "${oneLine(b.quote)}")_`);
    }
  }

  out.push("", "## Open decisions");
  if (audit.brief.openDecisions.length === 0) out.push("- All standard decisions are settled.");
  else out.push(...audit.brief.openDecisions.map((d) => `- ${d.label}: To be confirmed`));

  const tasks = audit.checklist.tasks;
  if (tasks.length > 0) {
    out.push("", "## Checklist");
    for (const t of tasks) {
      const item = byId.get(t.itemId);
      const key = item ? itemKey(item) : t.itemId;
      out.push(`- [${done[key] ? "x" : " "}] ${oneLine(item ? briefLineText(item, edits) : t.text)}`);
    }
  }
  return out.join("\n") + "\n";
}

export function questionGroups(questions: readonly ClientQuestion[]) {
  return (["blocker", "scope", "detail"] as const)
    .map((p) => ({ priority: p, label: PRIORITY[p].label, hint: PRIORITY[p].hint, questions: questions.filter((q) => q.priority === p) }))
    .filter((g) => g.questions.length > 0);
}

export function decisionLabel(id: string): string {
  return STANDARD_DECISIONS.find((d) => d.id === id)?.label ?? id;
}

export function safeFileName(title: string): string {
  const base = title.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 50);
  return `${base || "brief"}.md`;
}
