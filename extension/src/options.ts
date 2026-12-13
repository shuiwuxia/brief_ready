import { API_BASE_KEY, DEFAULT_API_BASE, cleanBase } from "./config";

const input = document.getElementById("base") as HTMLInputElement;
const msg = document.getElementById("msg") as HTMLElement;
const say = (text: string, ok: boolean) => { msg.textContent = text; msg.className = ok ? "ok" : "bad"; };

void chrome.storage.sync.get(API_BASE_KEY).then((v) => { input.value = typeof v[API_BASE_KEY] === "string" ? (v[API_BASE_KEY] as string) : DEFAULT_API_BASE; });

async function save() {
  const base = cleanBase(input.value);
  if (!base) { say("Enter an address starting with https:// (or http://localhost for testing).", false); return null; }
  // The extension can only talk to sites it has permission for. The default and localhost are built in.
  const builtIn = base === DEFAULT_API_BASE || base.startsWith("http://localhost") || base.startsWith("http://127.0.0.1");
  if (!builtIn && !(await chrome.permissions.request({ origins: [base + "/*"] }))) { say("Permission for that address was not granted, so it was not saved.", false); return null; }
  await chrome.storage.sync.set({ [API_BASE_KEY]: base });
  input.value = base; say("Saved. Reload Gmail or WhatsApp Web to use it.", true);
  return base;
}

document.getElementById("save")!.addEventListener("click", () => void save());
document.getElementById("reset")!.addEventListener("click", () => { input.value = DEFAULT_API_BASE; void save(); });
document.getElementById("test")!.addEventListener("click", async () => {
  const base = cleanBase(input.value);
  if (!base) { say("Enter a valid address first.", false); return; }
  say("Testing…", true);
  try {
    const res = await fetch(base + "/api/health", { cache: "no-store" });
    const j = (await res.json()) as { ok?: boolean; llm?: string };
    say(j.ok ? `Connected. The AI is ${j.llm === "configured" ? "set up" : "not set up on this server (checks will use the built-in scanner)"}.` : "The server answered, but it is not healthy.", Boolean(j.ok));
  } catch { say("Couldn't reach that address. Check it, and that you granted permission.", false); }
});
