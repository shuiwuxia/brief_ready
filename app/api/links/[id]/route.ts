// GET    /api/links/:id   the client's page: questions only
// DELETE /api/links/:id   the owner cancels the link (x-owner-key header)
import { handleGetPublic, handleRevoke } from "../../../../server/linksApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx): Promise<Response> {
  return handleGetPublic(request, (await params).id);
}
export async function DELETE(request: Request, { params }: Ctx): Promise<Response> {
  return handleRevoke(request, (await params).id);
}
