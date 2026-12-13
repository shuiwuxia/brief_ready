// POST /api/audit  { text: string, maskPII?: boolean }  ->  AuditApiResponse
// Runs on the server only, so the API key in .env.local never reaches the browser.
import { createClientFromEnv } from "../../../providers";
import { handleAuditRequest } from "../../../server/auditRequest";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  try {
    return await handleAuditRequest(request, () => createClientFromEnv());
  } catch (e) {
    console.error("[audit] unexpected error:", e instanceof Error ? e.message : e);
    return Response.json({ ok: false, error: "Something went wrong on our side. Please try again.", status: 500 }, { status: 500 });
  }
}
