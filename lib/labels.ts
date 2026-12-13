// Every word the user sees for a technical value lives here, so the UI never shows jargon.
import type { Category, Priority, Readiness, RejectCode, Status } from "../stage3/types";

export const STATUS: Record<Status, { label: string; hint: string }> = {
  confirmed: { label: "Confirmed", hint: "The client said this clearly." },
  unclear: { label: "Needs clarifying", hint: "Mentioned, but vague or open to more than one reading." },
  missing: { label: "Not mentioned", hint: "Every project needs this decided, but the message doesn't say." },
};

export const PRIORITY: Record<Priority, { label: string; hint: string }> = {
  blocker: { label: "Ask before quoting", hint: "You can't price the work without this." },
  scope: { label: "Affects the work", hint: "Changes how much there is to build." },
  detail: { label: "Nice to know", hint: "Useful, but it can wait." },
};

export const CATEGORY: Record<Category, string> = {
  deliverable: "Deliverable",
  feature: "Feature",
  constraint: "Limit or rule",
  date: "Date",
  responsibility: "Who does what",
};

export const VAGUE_CATEGORY: Record<string, string> = {
  "time": "Urgency without a date",
  "relative-date": "Relative date",
  "style": "Style word",
  "usability": "Ease-of-use word",
  "quality": "Quality word",
  "quantity": "Unclear amount",
  "effort": "Effort guess",
  "budget": "Budget word",
  "reference": "Comparison",
  "open-ended": "Open-ended",
  "hedge": "Maybe / might",
  "llm": "Spotted by the AI",
};

export const REJECTED: Record<RejectCode, string> = {
  QUOTE_NOT_FOUND: "These words aren't in the client's message.",
  QUOTE_PARTIAL_WORD: "Only part of a word matched.",
  QUOTE_TOO_SHORT: "The quote was too short to prove anything.",
  QUOTE_MISSING: "No words from the message were given as proof.",
  INVALID_STATUS_QUOTE_COMBO: "Marked as not mentioned, yet quoted. That's contradictory.",
  INVALID_ITEM: "The AI's entry couldn't be read.",
};

export function rejectedReason(code: string): string {
  return (REJECTED as Record<string, string>)[code] ?? "It failed the fact-check.";
}

/** Short names that fit on a scope-map tile. */
export const DECISION_SHORT: Record<string, string> = {
  "budget": "Budget", "deadline": "Deadline", "decision-maker": "Sign-off", "scope-boundary": "Scope",
  "platform": "Platform", "user-roles": "Users", "auth": "Login", "payments": "Payments", "integrations": "Integrations",
  "content": "Content", "design-assets": "Design", "hosting": "Hosting", "legal": "Legal",
  "testing": "Testing", "maintenance": "Support", "languages": "Languages",
};

export const PRIORITY_ROW: Record<Priority, string> = {
  blocker: "Must know before quoting",
  scope: "Affects the work",
  detail: "Nice to know",
};

/** The summary card: a title and one plain sentence that says what to do next. */
export function summaryText(r: Readiness): { title: string; sentence: string; tone: "red" | "amber" | "green" } {
  const open = r.unresolvedBlockers.map((id) => (DECISION_SHORT[id] ?? id).toLowerCase());
  if (open.length > 0) {
    const list = open.length === 1 ? open[0] : `${open.slice(0, -1).join(", ")} and ${open[open.length - 1]}`;
    return {
      title: "Not ready to quote",
      sentence: `${open.length} ${open.length === 1 ? "thing" : "things"} to ask before quoting: ${list}.`,
      tone: "red",
    };
  }
  if (r.label === "Ready") return { title: "Ready to quote", sentence: "The key details are confirmed. A few small ones may still be open.", tone: "green" };
  if (r.label === "Almost ready") return { title: "Almost ready to quote", sentence: "The must-knows are confirmed. A few details would firm up the quote.", tone: "amber" };
  return { title: "Not ready to quote", sentence: "The must-knows are confirmed, but much of the scope is still open.", tone: "red" };
}

/** Readiness in words. Colour follows the label, never the raw number. */
export function readinessText(r: Readiness): { title: string; detail: string; tone: "red" | "amber" | "green" } {
  const missing = r.unresolvedBlockers.length;
  if (r.label === "Blocked") {
    return {
      title: "Not ready to quote",
      detail: `${missing} key ${missing === 1 ? "detail is" : "details are"} still open.`,
      tone: "red",
    };
  }
  if (r.label === "Not ready") return { title: "Not ready to quote", detail: "Many details are still open.", tone: "red" };
  if (r.label === "Almost ready") return { title: "Almost ready", detail: "A few details would firm up the quote.", tone: "amber" };
  return { title: "Ready to quote", detail: "The key details are confirmed.", tone: "green" };
}

/** Stage 3's downgrade reasons, rephrased for people. */
export function downgradeText(reason: string | undefined): string | null {
  if (!reason) return null;
  const vague = /^Contains the vague terms? (.+)$/.exec(reason);
  if (vague) return `Uses vague wording: ${vague[1]}.`;
  if (reason === "No explicit date given") return "No calendar date was given.";
  if (reason === "No explicit amount given") return "No amount was given.";
  const relative = /^"(.+)" is a relative date, not a calendar date$/.exec(reason);
  if (relative) return `"${relative[1]}" depends on when the message was sent. A calendar date is needed.`;
  if (reason.startsWith("The statement mentions")) return "The AI's summary had numbers the client never wrote.";
  return reason;
}
