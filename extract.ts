import { ExtractionResponse, LIMITS, getExtractionJsonSchema, parseExtraction } from "./schemas";
import { PreScanHints, SYSTEM_PROMPT, buildUserPrompt } from "./prompt";

export interface LlmClient {
  complete(args: { system: string; user: string; jsonSchema: Record<string, unknown>; signal?: AbortSignal }): Promise<string>;
}

export type ExtractResult =
  | { ok: true; data: ExtractionResponse; attempts: number }
  | { ok: false; errors: string[]; attempts: number };

export interface ExtractOptions { maxAttempts?: number; signal?: AbortSignal }

export async function extract(
  originalText: string,
  hints: PreScanHints,
  client: LlmClient,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  if (typeof originalText !== "string" || originalText.trim().length === 0)
    return { ok: false, errors: ["The request text is empty"], attempts: 0 };
  if (originalText.length > LIMITS.maxInputChars)
    return { ok: false, errors: [`The request is longer than ${LIMITS.maxInputChars} characters`], attempts: 0 };

  // NaN/Infinity (e.g. from a bad env var) would otherwise skip the loop and return no errors.
  const requested = Number.isFinite(options.maxAttempts) ? Math.trunc(options.maxAttempts as number) : 2;
  const maxAttempts = Math.min(Math.max(requested, 1), 3);
  const jsonSchema = getExtractionJsonSchema();
  let errors: string[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let raw: string;
    try {
      raw = await client.complete({
        system: SYSTEM_PROMPT,
        user: buildUserPrompt(originalText, hints, attempt > 1 ? errors : undefined),
        jsonSchema,
        signal: options.signal,
      });
    } catch (e) {
      // Network or provider failure: do not retry blindly with different text, report it.
      return { ok: false, errors: [`Model call failed: ${e instanceof Error ? e.message : "unknown error"}`], attempts: attempt };
    }
    const parsed = parseExtraction(raw);
    if (parsed.ok) return { ok: true, data: parsed.data, attempts: attempt };
    errors = parsed.errors;
  }
  return { ok: false, errors, attempts: maxAttempts };
}
