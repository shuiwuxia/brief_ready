// ---------------------------------------------------------------------------
// Input contract (verbatim from the spec)
// ---------------------------------------------------------------------------

export type Category = "deliverable" | "feature" | "constraint" | "date" | "responsibility";
export type Status = "confirmed" | "unclear" | "missing";
export type Priority = "blocker" | "scope" | "detail";
export type DecisionId =
  | "budget" | "deadline" | "decision-maker" | "scope-boundary"
  | "platform" | "user-roles" | "auth" | "payments" | "integrations"
  | "content" | "design-assets" | "hosting" | "legal"
  | "testing" | "maintenance" | "languages" | "other";

// From Stage 2 (already validated by Zod, but do not trust it blindly)
export interface LlmItem {
  category: Category;
  statement: string;            // short normalised summary written by the LLM
  status: Status;
  quote: string | null;         // required for confirmed/unclear, null for missing
  reason: string;               // why it is unclear or missing
  decisionId: DecisionId | null; // which standard decision this item settles or leaves open
}
export interface LlmVagueTerm { quote: string; reason: string }
export interface LlmQuestion {
  text: string; priority: Priority;
  itemIndex: number | null;      // index into ExtractionResponse.items
  decisionId: DecisionId | null; // at least one of itemIndex / decisionId is set
}
export interface ExtractionResponse {
  items: LlmItem[]; vagueTerms: LlmVagueTerm[]; questions: LlmQuestion[];
}

// From Stage 1 (regex pre-scan). Positions are indexes into the ORIGINAL text, end is exclusive.
export interface Span { text: string; start: number; end: number }
export interface PreScanMatch {
  entryId: string;
  category: "time" | "relative-date" | "style" | "usability" | "quality" | "quantity"
    | "effort" | "budget" | "reference" | "open-ended" | "hedge";
  term: string; start: number; end: number; reason: string; question: string;
}
export interface PreScanResult {
  matches: PreScanMatch[];
  explicit: { dates: Span[]; money: Span[] };
  summary: { total: number; hasDate: boolean; hasMoney: boolean };
}

export interface AssembleInput {
  originalText: string;
  extraction: ExtractionResponse;
  preScan: PreScanResult;
  options?: { maxQuestions?: number /* default 8 */; downgradeOnVague?: boolean /* default true */ };
  /** Extra: decisions or points a PERSON confirmed (e.g. after a call). Never produced by the LLM. */
  userConfirmations?: UserConfirmation[];
}

/** What a person confirmed. Targets survive a re-run because they don't depend on item ids. */
export type ConfirmationTarget =
  | { kind: "decision"; decisionId: Exclude<DecisionId, "other"> }
  | { kind: "quote"; category: Category; quote: string };
export interface UserConfirmation { target: ConfirmationTarget; note: string }

// ---------------------------------------------------------------------------
// Output contract (names and guarantees from the spec; extra fields are marked)
// ---------------------------------------------------------------------------

export type StandardDecisionId = Exclude<DecisionId, "other">;
export type VagueCategory = PreScanMatch["category"];

export type RejectCode =
  | "QUOTE_NOT_FOUND"
  | "QUOTE_TOO_SHORT"
  | "QUOTE_PARTIAL_WORD"
  | "QUOTE_MISSING"
  | "INVALID_STATUS_QUOTE_COMBO"
  | "INVALID_ITEM"; // extra: malformed entry (bad category/status, empty statement, not an object)

export interface VerifiedItem {
  id: string; category: Category; statement: string; status: Status; originalStatus: Status;
  quote: string | null; start: number | null; end: number | null; occurrences: number;
  reason: string; downgradeReason?: string; decisionId: DecisionId | null; source: "llm" | "system";
  /** Extra: set when a person confirmed this point; `statement` then holds their note. */
  confirmedByUser?: { note: string };
}
export interface RejectedItem { index: number; kind: "item" | "vagueTerm"; statement: string;
  claimedStatus: Status | null; claimedQuote: string | null; code: string; message: string }
export interface VagueTerm { term: string; start: number; end: number; category: string;
  reason: string; question: string; source: "scan" | "llm" | "both" }
export interface DecisionState { id: DecisionId; label: string; priority: Priority;
  state: "settled" | "unclear" | "missing"; itemIds: string[] }
export interface Brief { sections: { title: string; bullets: { itemId: string; text: string; quote: string; byUser?: boolean }[]; toBeConfirmed: boolean }[];
  openDecisions: { id: DecisionId; label: string; state: "unclear" | "missing" }[]; markdown: string }
export interface ChecklistOpenEntry {
  id: string; text: string; kind: "unclear" | "missing";
  itemId: string;                 // extra
  decisionId: DecisionId | null;  // extra
}
export interface Checklist { tasks: { id: string; text: string; done: false; itemId: string }[];
  open: ChecklistOpenEntry[]; markdown: string }
export interface ClientQuestion { id: string; text: string; priority: Priority; itemId: string | null; decisionId: DecisionId | null }
export interface Readiness { score: number; label: "Ready" | "Almost ready" | "Not ready" | "Blocked";
  breakdown: { coverage: number; clarity: number; ownership: number }; unresolvedBlockers: DecisionId[] }
export interface AuditStats {
  confirmed: number; unclear: number; missing: number; rejected: number; downgraded: number;
  droppedQuestions: number; // extra: LLM questions discarded (bad index, rejected item, malformed)
}
export interface AuditResult {
  items: VerifiedItem[]; rejected: RejectedItem[]; vagueTerms: VagueTerm[]; decisions: DecisionState[];
  brief: Brief; checklist: Checklist; questions: ClientQuestion[]; readiness: Readiness;
  stats: AuditStats;
}

// ---------------------------------------------------------------------------
// Internal helpers shared between modules
// ---------------------------------------------------------------------------

export interface ResolvedOptions { maxQuestions: number; downgradeOnVague: boolean }

/** Pre-scan after defensive cleaning: only spans that fit inside the original text survive. */
export interface CleanPreScan {
  matches: PreScanMatch[];
  dates: Span[];
  money: Span[];
}
