// Reading a file the user picks: .txt, .md or .eml. Everything happens in the browser; nothing is uploaded anywhere.
export const MAX_FILE_BYTES = 300_000;
export const ACCEPTED = [".txt", ".md", ".eml"];

export type ReadResult = { ok: true; text: string; note: string | null } | { ok: false; error: string };

function decodeQuotedPrintable(s: string): string {
  const bytes: number[] = [];
  const joined = s.replace(/=\r?\n/g, "");
  for (let i = 0; i < joined.length; i++) {
    const c = joined[i];
    if (c === "=" && /^[0-9A-Fa-f]{2}$/.test(joined.slice(i + 1, i + 3))) { bytes.push(parseInt(joined.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...new TextEncoder().encode(c));
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(bytes));
}

function decodeBase64(s: string): string {
  try {
    const bin = atob(s.replace(/\s+/g, ""));
    return new TextDecoder("utf-8", { fatal: false }).decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
  } catch { return ""; }
}

function splitHeaders(raw: string): { headers: Record<string, string>; body: string } {
  const norm = raw.replace(/\r\n/g, "\n");
  const idx = norm.indexOf("\n\n");
  const head = idx === -1 ? norm : norm.slice(0, idx);
  const body = idx === -1 ? "" : norm.slice(idx + 2);
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\n[ \t]+/g, " ").split("\n")) {
    const m = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (m && !(m[1].toLowerCase() in headers)) headers[m[1].toLowerCase()] = m[2];
  }
  return { headers, body };
}

function decodeBody(headers: Record<string, string>, body: string): string {
  const enc = (headers["content-transfer-encoding"] ?? "").toLowerCase();
  if (enc.includes("quoted-printable")) return decodeQuotedPrintable(body);
  if (enc.includes("base64")) return decodeBase64(body);
  return body;
}

/** Pull the readable text out of a .eml file. Prefers the plain-text part; strips tags if only HTML exists. */
export function parseEml(raw: string): { subject: string; from: string; body: string } | null {
  const top = splitHeaders(raw);
  if (!top.headers["from"] && !top.headers["subject"] && !top.headers["content-type"]) return null;
  const ctype = top.headers["content-type"] ?? "";
  let plain = "", html = "";
  const boundary = /boundary="?([^";\s]+)"?/i.exec(ctype)?.[1];
  const visit = (headers: Record<string, string>, body: string, depth: number) => {
    const ct = (headers["content-type"] ?? "text/plain").toLowerCase();
    const b = /boundary="?([^";\s]+)"?/i.exec(headers["content-type"] ?? "")?.[1];
    if (ct.startsWith("multipart/") && b && depth < 4) {
      for (const part of body.split("--" + b)) {
        if (part.startsWith("--") || part.trim() === "") continue;
        const p = splitHeaders(part.replace(/^\r?\n/, ""));
        visit(p.headers, p.body, depth + 1);
      }
    } else if (ct.startsWith("text/plain") && !/attachment/i.test(headers["content-disposition"] ?? "")) plain += decodeBody(headers, body) + "\n";
    else if (ct.startsWith("text/html") && !/attachment/i.test(headers["content-disposition"] ?? "")) html += decodeBody(headers, body) + "\n";
  };
  void boundary;
  visit(top.headers, top.body, 0);
  let body = plain.trim();
  if (!body && html) {
    body = html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(p|div|li|tr)>/gi, "\n").replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, "\n\n").trim();
  }
  return { subject: top.headers["subject"] ?? "", from: top.headers["from"] ?? "", body };
}

export function interpretFile(name: string, size: number, raw: string): ReadResult {
  const lower = name.toLowerCase();
  if (!ACCEPTED.some((e) => lower.endsWith(e))) return { ok: false, error: "This app reads .txt, .md and .eml files. For other files, copy the text and paste it." };
  if (size > MAX_FILE_BYTES) return { ok: false, error: "This file is too large. Pick a smaller file, or paste only the client's part." };
  if (raw.includes("\u0000")) return { ok: false, error: "This doesn't look like a text file. Copy the text and paste it instead." };
  if (raw.trim() === "") return { ok: false, error: "This file is empty." };
  if (lower.endsWith(".eml")) {
    const eml = parseEml(raw);
    if (!eml || eml.body === "") return { ok: false, error: "We couldn't find the message text in this email file. Copy the text and paste it instead." };
    const head = [eml.from ? `From: ${eml.from}` : "", eml.subject ? `Subject: ${eml.subject}` : ""].filter(Boolean).join("\n");
    const text = (head ? head + "\n\n" : "") + eml.body;
    return { ok: true, text, note: "Read from the email file. Attachments are ignored." };
  }
  return { ok: true, text: raw.replace(/\r\n/g, "\n").trim(), note: null };
}

export async function readPickedFile(file: File): Promise<ReadResult> {
  if (file.size > MAX_FILE_BYTES) return interpretFile(file.name, file.size, "x");
  try { return interpretFile(file.name, file.size, await file.text()); }
  catch { return { ok: false, error: "We couldn't open this file. Copy the text and paste it instead." }; }
}
