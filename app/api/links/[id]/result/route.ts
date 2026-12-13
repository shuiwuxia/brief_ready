// GET /api/links/:id/result   the owner reads the answers (x-owner-key header)
import { handleOwnerResult } from "../../../../../server/linksApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return handleOwnerResult(request, (await params).id);
}
