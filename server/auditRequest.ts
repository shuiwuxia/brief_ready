// Everything between "HTTP request arrives" and "audit runs", testable without Next.js.
import type { LlmClient } from "../extract";
import { handleAudit } from "../app/api/audit/handler";
import { checkRate } from "./rateLimit";
import { jsonError, readJsonLimited, visitorKey } from "./http";

const MAX_BODY_BYTES = 120_000; // 20,000 characters, even if every one is a 4-byte emoji, plus JSON overhead

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export async function handleAuditRequest(request: Request, makeClient: () => LlmClient): Promise<Response> {
  const read = await readJsonLimited(request, MAX_BODY_BYTES);
  if (!read.ok) return jsonError(read.status, read.error);

  const key = "audit:" + visitorKey(request);
  const perMinute = await checkRate(key + ":m", envInt("RATE_LIMIT_AUDIT_PER_MIN", 20), 60);
  const perDay = perMinute.ok ? await checkRate(key + ":d", envInt("RATE_LIMIT_AUDIT_PER_DAY", 300), 86_400) : perMinute;
  if (!perMinute.ok || !perDay.ok) {
    const wait = !perMinute.ok ? perMinute.retryAfterSec : perDay.retryAfterSec;
    const msg = !perMinute.ok
      ? `You're going a bit fast. Please wait ${wait} second${wait === 1 ? "" : "s"} and try again.`
      : "You've reached today's limit for checks. Please come back tomorrow.";
    return jsonError(429, msg, { "Retry-After": String(wait) });
  }

  const result = await handleAudit(read.body, makeClient);
  return Response.json(result, { status: result.ok ? 200 : result.status });
}
