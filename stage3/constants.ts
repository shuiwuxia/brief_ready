import type { Category, DecisionId, Priority, StandardDecisionId, VagueCategory } from "./types";

export interface StandardDecision {
  id: StandardDecisionId;
  label: string;
  priority: Priority;
  /** Category used when the system creates a Missing item for this decision. */
  defaultCategory: Category;
  /** What the decision covers, in plain words. */
  description: string;
  /** Statement for the system-created Missing item. */
  missingStatement: string;
  /** Polite, client-friendly question used when nothing better exists. */
  fallbackQuestion: string;
}

/** The fixed checklist every project needs settled. ORDER MATTERS (used for sorting and output). */
export const STANDARD_DECISIONS: readonly StandardDecision[] = [
  // blocker
  {
    id: "budget", label: "Budget", priority: "blocker", defaultCategory: "constraint",
    description: "the budget or budget range",
    missingStatement: "Budget has not been stated",
    fallbackQuestion: "Do you have a budget or budget range in mind for this project?",
  },
  {
    id: "deadline", label: "Deadline", priority: "blocker", defaultCategory: "date",
    description: "the delivery date",
    missingStatement: "Deadline has not been stated",
    fallbackQuestion: "Is there a specific date you need this delivered by?",
  },
  {
    id: "decision-maker", label: "Decision-maker", priority: "blocker", defaultCategory: "responsibility",
    description: "who approves and signs off",
    missingStatement: "Who approves and signs off has not been stated",
    fallbackQuestion: "Who will review the work and give the final sign-off?",
  },
  {
    id: "scope-boundary", label: "Scope boundary", priority: "blocker", defaultCategory: "constraint",
    description: "what is in and out of scope",
    missingStatement: "What is in and out of scope has not been stated",
    fallbackQuestion: "Could you confirm what is included in this project, and anything that is explicitly out of scope?",
  },
  // scope
  {
    id: "platform", label: "Platform", priority: "scope", defaultCategory: "constraint",
    description: "the target platforms",
    missingStatement: "Target platform has not been stated",
    fallbackQuestion: "Which platforms should this work on (for example web, iOS or Android)?",
  },
  {
    id: "user-roles", label: "User roles", priority: "scope", defaultCategory: "feature",
    description: "the types of users and what each can do",
    missingStatement: "User roles have not been stated",
    fallbackQuestion: "What types of users will use it, and what should each of them be able to do?",
  },
  {
    id: "auth", label: "Authentication", priority: "scope", defaultCategory: "feature",
    description: "how users sign in",
    missingStatement: "Sign-in requirements have not been stated",
    fallbackQuestion: "Will users need to sign in, and if so, how would you like that to work?",
  },
  {
    id: "payments", label: "Payments", priority: "scope", defaultCategory: "feature",
    description: "whether and how payments are taken",
    missingStatement: "Payment requirements have not been stated",
    fallbackQuestion: "Will the product need to take payments? If so, do you have a preferred provider?",
  },
  {
    id: "integrations", label: "Integrations", priority: "scope", defaultCategory: "feature",
    description: "existing tools or systems to connect to",
    missingStatement: "Integrations have not been stated",
    fallbackQuestion: "Are there any existing tools or systems this needs to connect to?",
  },
  {
    id: "content", label: "Content", priority: "scope", defaultCategory: "responsibility",
    description: "who supplies text, images, data",
    missingStatement: "Who supplies text, images and data has not been stated",
    fallbackQuestion: "Who will provide the text, images and any data the product needs?",
  },
  {
    id: "design-assets", label: "Design assets", priority: "scope", defaultCategory: "responsibility",
    description: "logos, brand guidelines and designs",
    missingStatement: "Design assets have not been stated",
    fallbackQuestion: "Do you have a logo, brand guidelines or designs we should follow?",
  },
  {
    id: "hosting", label: "Hosting", priority: "scope", defaultCategory: "responsibility",
    description: "hosting, domain, accounts",
    missingStatement: "Who handles hosting, domain and accounts has not been stated",
    fallbackQuestion: "Who will look after hosting, the domain and any accounts that are needed?",
  },
  {
    id: "legal", label: "Legal & compliance", priority: "scope", defaultCategory: "constraint",
    description: "privacy, GDPR, accessibility",
    missingStatement: "Privacy, GDPR and accessibility requirements have not been stated",
    fallbackQuestion: "Are there any privacy, GDPR or accessibility requirements we should meet?",
  },
  // detail
  {
    id: "testing", label: "Testing", priority: "detail", defaultCategory: "responsibility",
    description: "who does QA",
    missingStatement: "Who does testing (QA) has not been stated",
    fallbackQuestion: "Who will test the work before launch?",
  },
  {
    id: "maintenance", label: "Maintenance", priority: "detail", defaultCategory: "responsibility",
    description: "support after launch",
    missingStatement: "Support after launch has not been stated",
    fallbackQuestion: "Will you need any support or maintenance after launch?",
  },
  {
    id: "languages", label: "Languages", priority: "detail", defaultCategory: "constraint",
    description: "which languages to support",
    missingStatement: "Supported languages have not been stated",
    fallbackQuestion: "Which language or languages should the product support?",
  },
];

export const MISSING_REASON = "The client's message does not mention this.";

export const OWNERSHIP_SET: readonly StandardDecisionId[] = [
  "content", "hosting", "design-assets", "testing", "maintenance", "decision-maker",
];

export const CATEGORIES: readonly Category[] = ["deliverable", "feature", "constraint", "date", "responsibility"];
export const STATUSES = ["confirmed", "unclear", "missing"] as const;
export const PRIORITIES: readonly Priority[] = ["blocker", "scope", "detail"];
export const ALL_DECISION_IDS: readonly DecisionId[] = [...STANDARD_DECISIONS.map((d) => d.id), "other"];

export const CATEGORY_PREFIX: Readonly<Record<Category, string>> = {
  deliverable: "d", feature: "f", constraint: "c", date: "t", responsibility: "r",
};

export const PRIORITY_RANK: Readonly<Record<Priority, number>> = { blocker: 0, scope: 1, detail: 2 };
export const PRIORITY_WEIGHT: Readonly<Record<Priority, number>> = { blocker: 3, scope: 2, detail: 1 };
export const STATE_CREDIT = { settled: 1, unclear: 0.25, missing: 0 } as const;

export const VAGUE_CATEGORIES: readonly VagueCategory[] = [
  "time", "relative-date", "style", "usability", "quality", "quantity",
  "effort", "budget", "reference", "open-ended", "hedge",
];

export const VAGUE_CATEGORY_DECISION: Readonly<Partial<Record<VagueCategory, StandardDecisionId>>> = {
  "time": "deadline",
  "relative-date": "deadline",
  "budget": "budget",
  "reference": "integrations",
  "open-ended": "scope-boundary",
};

export const VAGUE_CATEGORY_PRIORITY: Readonly<Record<VagueCategory, Priority>> = {
  "time": "blocker", "relative-date": "blocker", "budget": "blocker",
  "style": "scope", "usability": "scope", "quality": "scope", "quantity": "scope",
  "reference": "scope", "effort": "scope",
  "hedge": "detail", "open-ended": "detail",
};

/** Category label used for vague terms only the LLM found. */
export const LLM_VAGUE_CATEGORY = "llm";
export const LLM_ONLY_VAGUE_PRIORITY: Priority = "detail";

export function genericVagueQuestion(term: string): string {
  return `Could you tell us a little more about what you mean by "${term}"?`;
}

export const DEFAULT_MAX_QUESTIONS = 8;
export const MIN_QUOTE_VISIBLE_CHARS = 3;

export const TO_BE_CONFIRMED = "To be confirmed";

export const BRIEF_SECTIONS: readonly { title: string; category: Category }[] = [
  { title: "Deliverables", category: "deliverable" },
  { title: "Features", category: "feature" },
  { title: "Constraints", category: "constraint" },
  { title: "Dates", category: "date" },
  { title: "Responsibilities", category: "responsibility" },
];
export const OPEN_DECISIONS_TITLE = "Open decisions";
export const BRIEF_TITLE = "Project brief";
export const BRIEF_NOTE = "_This brief contains only details the client has explicitly confirmed. Everything else is listed as to be confirmed._";
export const ALL_DECISIONS_SETTLED = "All standard decisions are settled.";

export function decisionIndex(id: DecisionId | null): number {
  if (id === null) return STANDARD_DECISIONS.length + 1;
  const i = STANDARD_DECISIONS.findIndex((d) => d.id === id);
  return i === -1 ? STANDARD_DECISIONS.length : i; // "other" sorts after the 16 standard ones
}

export function findDecision(id: DecisionId | null): StandardDecision | undefined {
  return id === null ? undefined : STANDARD_DECISIONS.find((d) => d.id === id);
}
