// Files the user can take to other tools. These are plain files to import by hand, not live integrations.
import type { AuditResult, VerifiedItem } from "../stage3/types";
import { briefLineText } from "./format";
import { itemKey } from "./session";

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** CSV cell: quoted, quotes doubled, and a leading = + - @ neutralised so a spreadsheet never runs it as a formula. */
export function csvCell(value: string): string {
  let v = value.replace(/\r?\n/g, " ");
  if (/^[=+\-@\t]/.test(v)) v = `'${v}`;
  return `"${v.replace(/"/g, '""')}"`;
}

/** One row per confirmed task. Columns use the names Jira's CSV import and Linear's importer expect; both let you map columns anyway. */
export function tasksCsv(
  audit: AuditResult, edits: Readonly<Record<string, string>>, done: Readonly<Record<string, boolean>>, title: string,
): string {
  const byId = new Map(audit.items.map((i) => [i.id, i]));
  const header = ["Summary", "Description", "Issue Type", "Priority", "Status"];
  const rows = audit.checklist.tasks.map((t) => {
    const item: VerifiedItem | undefined = byId.get(t.itemId);
    const summary = oneLine(item ? briefLineText(item, edits) : t.text).slice(0, 250);
    const key = item ? itemKey(item) : t.itemId;
    const source = item?.quote ? `Client wrote: "${oneLine(item.quote)}"` : "Confirmed by you";
    return [summary, `${source} (from brief: ${oneLine(title)})`, "Task", "Medium", done[key] ? "Done" : "To Do"];
  });
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function fileNameFor(title: string, ext: string): string {
  const base = title.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 50) || "brief";
  return `${base}.${ext}`;
}
