// Stage 1 -> Stage 2 -> Stage 3 in one call. Used by the Next.js API route.
import { preScan } from "./prescan";
import { extract, type ExtractOptions, type LlmClient } from "./extract";
import { maskPII, unmaskDeep } from "./pii";
import { assemble } from "./stage3/assemble";
import type { AssembleInput, AuditResult, ExtractionResponse, PreScanResult } from "./stage3/types";

export interface RunAuditResult {
  audit: AuditResult;
  /** "ok": the model answered; "degraded": extraction failed, the audit is built from the pre-scan only. */
  mode: "ok" | "degraded";
  attempts: number;
  errors: string[];
  /** The validated model output with any hidden emails/phones put back (null when degraded). */
  extraction: ExtractionResponse | null;
  /** How many emails / phone numbers were hidden from the model. */
  hidden: { emails: number; phones: number };
}

export interface AuditOptions {
  extract?: ExtractOptions;
  assemble?: AssembleInput["options"];
  /** Replace emails and phone numbers before the text goes to the model. */
  maskPII?: boolean;
}

const EMPTY: ExtractionResponse = { items: [], vagueTerms: [], questions: [] };

/**
 * Stage 2 -> Stage 3 with an existing pre-scan. Never throws: if the model fails, the user still
 * gets a full "everything to be confirmed" audit with the scanner's vague terms and fallback questions.
 */
export async function runAudit(
  originalText: string, scan: PreScanResult, client: LlmClient, options: AuditOptions = {},
): Promise<RunAuditResult> {
  const masked = options.maskPII ? maskPII(originalText) : null;
  const modelText = masked ? masked.text : originalText;

  const result = await extract(modelText, scan, client, options.extract).catch((e: unknown) => ({
    ok: false as const, errors: [`Unexpected error: ${e instanceof Error ? e.message : String(e)}`], attempts: 0,
  }));
  // Quotes may contain "[email 1]"; put the real values back so they verify against the original.
  const extraction = result.ok ? (masked ? unmaskDeep(result.data, masked.tokens) : result.data) : null;
  const audit = assemble({ originalText, preScan: scan, extraction: extraction ?? EMPTY, options: options.assemble });
  return {
    audit,
    mode: result.ok ? "ok" : "degraded",
    attempts: result.attempts,
    errors: result.ok ? [] : result.errors,
    extraction,
    hidden: masked ? masked.counts : { emails: 0, phones: 0 },
  };
}

/**
 * The whole pipeline from raw text. Returns an error instead of throwing when Stage 1 refuses the
 * input (not a string, or longer than its limit); otherwise behaves like runAudit.
 */
export async function auditMessage(
  originalText: string, client: LlmClient, options: AuditOptions = {},
): Promise<{ ok: true; result: RunAuditResult; scan: PreScanResult } | { ok: false; error: string }> {
  let scan: PreScanResult;
  try {
    scan = preScan(originalText);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The message could not be scanned" };
  }
  return { ok: true, result: await runAudit(originalText, scan, client, options), scan };
}
