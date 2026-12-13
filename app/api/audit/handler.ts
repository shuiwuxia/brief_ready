// Framework-free logic behind POST /api/audit, so it can be tested without Next.js.
import { auditMessage } from "../../../pipeline";
import { MAX_INPUT_CHARS } from "../../../prescan";
import type { LlmClient } from "../../../extract";
import type { AuditResult, ExtractionResponse, PreScanResult } from "../../../stage3/types";

export interface AuditRequestBody { text: string; maskPII?: boolean }

export type AuditApiResponse =
  | {
      ok: true;
      mode: "ok" | "degraded";
      /** Plain-language explanation when mode is "degraded". */
      notice: string | null;
      extraction: ExtractionResponse | null;
      preScan: PreScanResult;
      audit: AuditResult;
      hidden: { emails: number; phones: number };
    }
  | { ok: false; error: string; status: number };

/** Turn technical failures into one sentence a non-technical user understands. */
export function friendlyNotice(errors: readonly string[]): string {
  const all = errors.join(" ").toLowerCase();
  if (all.includes("set llm_provider")) return "The AI isn't set up yet (no API key on the server), so this check uses only our built-in scanner.";
  if (/\b(401|403)\b|api key|permission/.test(all)) return "The AI service refused our key. Check LLM_API_KEY in .env.local.";
  if (/\b429\b|quota|rate/.test(all)) return "The AI is busy right now (too many requests). Wait a minute and try again.";
  if (/timeout|timed out|aborted/.test(all)) return "The AI took too long to answer. Try again in a moment.";
  if (/fetch failed|network|enotfound|econn/.test(all)) return "We couldn't reach the AI service. Check your internet connection and try again.";
  if (/not valid json|items\.|questions\.|vagueterms\.|\(root\)/.test(all)) return "The AI's answer didn't pass our checks, even after a retry. Try again.";
  if (/blocked|refused/.test(all)) return "The AI declined to read this message.";
  return "Something went wrong with the AI.";
}

function parseBody(body: unknown): AuditRequestBody | string {
  if (typeof body !== "object" || body === null) return "Send the message as JSON: { text }.";
  const { text, maskPII } = body as Record<string, unknown>;
  if (typeof text !== "string" || text.trim() === "") return "Paste the client's message first.";
  if (text.length > MAX_INPUT_CHARS) {
    return `This message is too long (${text.length.toLocaleString("en")} characters). The limit is ${MAX_INPUT_CHARS.toLocaleString("en")}.`;
  }
  return { text, maskPII: maskPII !== false };
}

export async function handleAudit(body: unknown, makeClient: () => LlmClient): Promise<AuditApiResponse> {
  const req = parseBody(body);
  if (typeof req === "string") return { ok: false, error: req, status: 400 };

  // A missing key should not break the app: fall back to the scanner-only audit.
  let client: LlmClient;
  try {
    client = makeClient();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    client = { complete: async () => { throw new Error(message); } };
  }

  // The hosting platform stops a request after 60 seconds, so the AI gets a budget of its own. When it runs out,
  // the scanner-only audit answers instead and the notice says so; the visitor never sees a hung page.
  const budget = Number(process.env.AUDIT_AI_BUDGET_MS);
  const budgetMs = Number.isFinite(budget) && budget > 0 ? budget : 45_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Awaited<ReturnType<typeof auditMessage>>>((resolve) => {
    timer = setTimeout(() => {
      const noAi: LlmClient = { complete: async () => { throw new Error("timed out"); } };
      resolve(auditMessage(req.text, noAi, { maskPII: req.maskPII }));
    }, budgetMs);
  });
  const out = await Promise.race([auditMessage(req.text, client, { maskPII: req.maskPII }), late]).finally(() => clearTimeout(timer));
  if (!out.ok) return { ok: false, error: "We couldn't read this message. Try removing unusual characters.", status: 400 };

  const { result, scan } = out;
  if (result.mode === "degraded") console.warn("[audit] degraded:", result.errors.join(" | "));
  return {
    ok: true,
    mode: result.mode,
    notice: result.mode === "degraded" ? friendlyNotice(result.errors) : null,
    extraction: result.extraction,
    preScan: scan,
    audit: result.audit,
    hidden: result.hidden,
  };
}
