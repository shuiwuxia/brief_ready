// GET /api/health -> what is available on this deployment. Never reveals secrets.
import { dbStatus } from "../../../server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const db = await dbStatus();
  const llm = process.env.LLM_PROVIDER?.trim() && process.env.LLM_API_KEY?.trim() ? "configured" : "not-configured";
  return Response.json(
    { ok: true, db, llm, features: { answerLinks: db === "connected" } },
    { headers: { "Cache-Control": "no-store" } },
  );
}
