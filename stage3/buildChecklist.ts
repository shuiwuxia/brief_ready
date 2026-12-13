import { oneLine } from "./normalize";
import type { Checklist, ChecklistOpenEntry, DecisionState, VerifiedItem } from "./types";

type Task = Checklist["tasks"][number];

const TASK_CATEGORIES = new Set(["deliverable", "feature", "responsibility"]);

function buildTasks(items: readonly VerifiedItem[]): Task[] {
  return items
    .filter((i) => i.status === "confirmed" && TASK_CATEGORIES.has(i.category))
    .map((i) => ({ id: `task-${i.id}`, text: i.statement, done: false as const, itemId: i.id }));
}

/**
 * One open entry per unclear or missing item, unless the item belongs to a decision that is
 * already settled by another, confirmed item (then nothing is waiting on an answer).
 * Every unresolved standard decision is covered, because it always has at least one unclear or
 * missing item (LLM-made or system-made).
 */
function buildOpen(items: readonly VerifiedItem[], decisions: readonly DecisionState[]): ChecklistOpenEntry[] {
  const settled = new Set(decisions.filter((d) => d.state === "settled").map((d) => d.id));
  const open: ChecklistOpenEntry[] = [];
  for (const item of items) {
    if (item.status === "confirmed") continue;
    if (item.decisionId !== null && settled.has(item.decisionId)) continue;
    open.push({
      id: `open-${item.id}`, text: item.statement, kind: item.status,
      itemId: item.id, decisionId: item.decisionId,
    });
  }
  return open;
}

function taskLine(task: Task): string {
  return `- [ ] ${oneLine(task.text)}`;
}

function openLine(entry: ChecklistOpenEntry): string {
  const tag = entry.kind === "unclear" ? "Unclear" : "Missing";
  return `- [ ] **${tag}:** ${oneLine(entry.text)}`;
}

function checklistMarkdown(tasks: readonly Task[], open: readonly ChecklistOpenEntry[]): string {
  const taskLines = tasks.length === 0 ? ["_No confirmed tasks yet._"] : tasks.map(taskLine);
  const openLines = open.length === 0 ? ["_Nothing is waiting on the client._"] : open.map(openLine);
  return [
    "# Checklist",
    ["## Tasks", ...taskLines].join("\n"),
    ["## Open items (need an answer from the client)", ...openLines].join("\n"),
  ].join("\n\n") + "\n";
}

export function buildChecklist(items: readonly VerifiedItem[], decisions: readonly DecisionState[]): Checklist {
  const tasks = buildTasks(items);
  const open = buildOpen(items, decisions);
  return { tasks, open, markdown: checklistMarkdown(tasks, open) };
}
