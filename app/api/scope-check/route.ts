// POST /api/scope-check  { lock, message, maskPII? }  ->  ScopeApiResponse
// Compares a new client message with the locked scope. Nothing is stored on the server.
import { createClientFromEnv } from "../../../providers";
import { handleScopeRequest } from "../../../server/scopeRequest";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  try {
    return await handleScopeRequest(request, () => createClientFromEnv());
  } catch (e) {
    console.error("[scope-check] unexpected error:", e instanceof Error ? e.message : e);
    return Response.json({ ok: false, error: "Something went wrong on our side. Please try again.", status: 500 }, { status: 500 });
  }
}
