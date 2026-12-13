import { z } from "zod";

// ---------- Shared vocabulary (keep in sync with Stage 3 constants.ts) ----------
export const CATEGORIES = ["deliverable", "feature", "constraint", "date", "responsibility"] as const;
export const STATUSES = ["confirmed", "unclear", "missing"] as const;
export const PRIORITIES = ["blocker", "scope", "detail"] as const;
export const DECISION_IDS = [
  "budget", "deadline", "decision-maker", "scope-boundary",
  "platform", "user-roles", "auth", "payments", "integrations", "content", "design-assets", "hosting", "legal",
  "testing", "maintenance", "languages", "other",
] as const;

export type Category = (typeof CATEGORIES)[number];
export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type DecisionId = (typeof DECISION_IDS)[number];

export const DECISION_INFO: Record<Exclude<DecisionId, "other">, { label: string; priority: Priority }> = {
  "budget": { label: "Budget", priority: "blocker" },
  "deadline": { label: "Deadline or launch date", priority: "blocker" },
  "decision-maker": { label: "Who approves and signs off", priority: "blocker" },
  "scope-boundary": { label: "What is in and out of scope", priority: "blocker" },
  "platform": { label: "Platform and devices", priority: "scope" },
  "user-roles": { label: "User roles", priority: "scope" },
  "auth": { label: "Login and accounts", priority: "scope" },
  "payments": { label: "Payments", priority: "scope" },
  "integrations": { label: "Integrations with other systems", priority: "scope" },
  "content": { label: "Who supplies text, images and data", priority: "scope" },
  "design-assets": { label: "Branding and design files", priority: "scope" },
  "hosting": { label: "Hosting, domain and accounts", priority: "scope" },
  "legal": { label: "Privacy, GDPR and accessibility", priority: "scope" },
  "testing": { label: "Who does testing and QA", priority: "detail" },
  "maintenance": { label: "Support after launch", priority: "detail" },
  "languages": { label: "Languages", priority: "detail" },
};

export const LIMITS = { items: 80, vagueTerms: 40, questions: 25, maxRawChars: 200_000, maxInputChars: 20_000 } as const;

// ---------- Field helpers ----------
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const noControl = (s: string) => !CONTROL_CHARS.test(s);
const text = (min: number, max: number) =>
  z.string().trim().min(min).max(max).refine(noControl, "contains control characters");

// ---------- Item ----------
export const LlmItemSchema = z
  .object({
    category: z.enum(CATEGORIES),
    statement: text(3, 200),
    status: z.enum(STATUSES),
    quote: z.string().trim().max(500).refine(noControl, "contains control characters").nullable(),
    reason: z.string().trim().max(300).refine(noControl, "contains control characters"),
    decisionId: z.enum(DECISION_IDS).nullable(),
  })
  .superRefine((item, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (item.status === "missing") {
      if (item.quote !== null) fail("quote", "a missing item must have quote = null");
      if (item.reason.length < 5) fail("reason", "a missing item needs a reason");
    } else {
      if (item.quote === null || item.quote.length < 3) fail("quote", "a confirmed or unclear item needs an exact quote (3+ characters)");
      if (item.status === "unclear" && item.reason.length < 5) fail("reason", "an unclear item needs a reason");
    }
  });

export const LlmVagueTermSchema = z.object({
  quote: text(3, 200),
  reason: text(5, 300),
});

export const LlmQuestionSchema = z
  .object({
    text: text(8, 300),
    priority: z.enum(PRIORITIES),
    itemIndex: z.number().int().min(0).nullable(),
    decisionId: z.enum(DECISION_IDS).nullable(),
  })
  .superRefine((q, ctx) => {
    if (q.itemIndex === null && q.decisionId === null)
      ctx.addIssue({ code: "custom", path: ["itemIndex"], message: "a question must link to an item or a decision" });
  });

export const ExtractionResponseSchema = z
  .object({
    items: z.array(LlmItemSchema).max(LIMITS.items),
    vagueTerms: z.array(LlmVagueTermSchema).max(LIMITS.vagueTerms),
    questions: z.array(LlmQuestionSchema).max(LIMITS.questions),
  })
  .superRefine((res, ctx) => {
    res.questions.forEach((q, i) => {
      if (q.itemIndex !== null && q.itemIndex >= res.items.length)
        ctx.addIssue({ code: "custom", path: ["questions", i, "itemIndex"], message: `itemIndex ${q.itemIndex} does not exist (only ${res.items.length} items)` });
    });
  });

export type LlmItem = z.infer<typeof LlmItemSchema>;
export type LlmVagueTerm = z.infer<typeof LlmVagueTermSchema>;
export type LlmQuestion = z.infer<typeof LlmQuestionSchema>;
export type ExtractionResponse = z.infer<typeof ExtractionResponseSchema>;

// ---------- Parsing ----------
export type ParseResult = { ok: true; data: ExtractionResponse } | { ok: false; errors: string[] };

export function parseExtraction(raw: unknown): ParseResult {
  let value: unknown = raw;
  if (typeof raw === "string") {
    if (raw.length > LIMITS.maxRawChars) return { ok: false, errors: ["Model output is too long"] };
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    try { value = JSON.parse(cleaned); }
    catch { return { ok: false, errors: ["Model output is not valid JSON"] }; }
  }
  const result = ExtractionResponseSchema.safeParse(value);
  if (result.success) return { ok: true, data: result.data };
  const errors = result.error.issues.slice(0, 10).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
  return { ok: false, errors };
}

// ---------- JSON Schema for the provider ----------
// Providers accept different JSON Schema keywords, so length/size limits are removed here.
// Zod re-checks every limit on the way back in, so nothing is lost.
const UNSUPPORTED = new Set(["minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum", "pattern", "format", "$schema"]);
function strip(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strip);
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) if (!UNSUPPORTED.has(k)) out[k] = strip(v);
    return out;
  }
  return node;
}
export function getExtractionJsonSchema(): Record<string, unknown> {
  return strip(z.toJSONSchema(ExtractionResponseSchema)) as Record<string, unknown>;
}
