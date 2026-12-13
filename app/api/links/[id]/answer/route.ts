// POST /api/links/:id/answer  { answers: [...] }   one submission per link
import { handleAnswer } from "../../../../../server/linksApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return handleAnswer(request, (await params).id);
}
