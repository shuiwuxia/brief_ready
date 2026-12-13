// Framework-free logic behind POST /api/scope-check, testable without Next.js.
// The server stores nothing: the browser sends the locked scope and the new message every time.
import type { LlmClient } from "../extract";
import { friendlyNotice } from "../app/api/audit/handler";
import { checkScope, checkWithoutAi, draftReplies } from "./check";
import { sanitizeLock } from "./lock";
import { LIMITS, type ScopeCheckResult } from "./types";

export type ScopeApiResponse = ({ ok: true; checkedAt: number } & ScopeCheckResult) | { ok: false; error: string; status: number };

export async function handleScopeCheck(body: unknown, makeClient: () => LlmClient, now: number = Date.now()): Promise<ScopeApiResponse> {
  if (typeof body !== "object" || body === null) return { ok: false, error: "Send { lock, message } as JSON.", status: 400 };
  const { lock: rawLock, message, maskPII } = body as Record<string, unknown>;
  if (typeof message !== "string" || message.trim() === "") return { ok: false, error: "Paste the client's new message first.", status: 400 };
  if (message.length > LIMITS.message) {
    return { ok: false, error: `This message is too long (${message.length.toLocaleString("en")} characters). The limit is ${LIMITS.message.toLocaleString("en")}.`, status: 400 };
  }
  const lock = sanitizeLock(rawLock);
  if (typeof lock === "string") return { ok: false, error: lock, status: 400 };

  let client: LlmClient;
  try { client = makeClient(); }
  catch (e) { const m = e instanceof Error ? e.message : String(e); client = { complete: async () => { throw new Error(m); } }; }

  // The hosting platform stops a request after 60 seconds, so the AI gets a budget of its own. When it runs out,
  // the code-only rules answer instead and the notice says so; the visitor never sees a hung or broken page.
  const budget = Number(process.env.SCOPE_AI_BUDGET_MS);
  const budgetMs = Number.isFinite(budget) && budget > 0 ? budget : 40_000;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ScopeCheckResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      const flags = checkWithoutAi(lock, message);
      resolve({ mode: "degraded", notice: "The AI took too long to answer, so this check used only our built-in rules.", flags, dropped: 0, replies: draftReplies(flags) });
    }, budgetMs);
  });
  const result = await Promise.race([
    checkScope(lock, message, client, friendlyNotice, { maskPII: maskPII !== false, signal: controller.signal }), late,
  ]).finally(() => clearTimeout(timer));
  if (result.mode === "degraded") console.warn("[scope-check] degraded");
  return { ok: true, checkedAt: now, ...result };
}
