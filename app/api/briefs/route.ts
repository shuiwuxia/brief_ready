// GET /api/briefs -> the signed-in Google user's saved briefs
// PUT /api/briefs { session } -> save one
// DELETE /api/briefs -> remove all of them
import { handleClearBriefs, handleListBriefs, handleSaveBrief } from "../../../server/briefsApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request) => handleListBriefs(request);
export const PUT = (request: Request) => handleSaveBrief(request);
export const DELETE = (request: Request) => handleClearBriefs(request);
