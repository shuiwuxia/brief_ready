/** Where the BriefReady server lives. Changeable on the extension's options page. */
export const DEFAULT_API_BASE = "https://brief-ready-gray-theta.vercel.app";
export const API_BASE_KEY = "apiBase";

/** Accept only https sites, or http on this computer. Returns the clean origin, or null. */
export function cleanBase(input: string): string | null {
  try {
    const u = new URL(input.trim());
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return null;
    return u.origin;
  } catch { return null; }
}
