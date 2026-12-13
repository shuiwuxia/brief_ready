// POST /api/links  { from?, questions: [{ id, text, decisionId }] } -> { id, ownerKey, expiresAt }
import { handleCreateLink } from "../../../server/linksApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return handleCreateLink(request);
}
