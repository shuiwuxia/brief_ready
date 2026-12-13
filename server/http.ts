// Small helpers shared by API routes.
import { createHash } from "node:crypto";

export type Limited = { ok: true; body: unknown } | { ok: false; status: number; error: string };

/** Read a JSON body but refuse anything bigger than maxBytes (without buffering it all). */
export async function readJsonLimited(request: Request, maxBytes: number): Promise<Limited> {
  const tooBig = { ok: false as const, status: 413, error: "That request is too large. Try a shorter message." };
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return tooBig;
  let text = "";
  try {
    if (!request.body) return { ok: false, status: 400, error: "Send the request as JSON." };
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) { void reader.cancel().catch(() => {}); return tooBig; }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch {
    return { ok: false, status: 400, error: "We couldn't read that request. Try again." };
  }
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Send the request as JSON." };
  }
}

/** A stable, anonymous key for the visitor (hash of the IP; the raw IP is never stored). */
export function visitorKey(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = fwd || request.headers.get("x-real-ip") || "local";
  return createHash("sha256").update("briefready:" + ip).digest("hex").slice(0, 24);
}

export function jsonError(status: number, error: string, headers?: Record<string, string>): Response {
  return Response.json({ ok: false, error, status }, { status, headers });
}
