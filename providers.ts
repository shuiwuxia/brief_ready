import type { LlmClient } from "./extract";

interface Config {
  apiKey: string; model: string; baseUrl?: string; timeoutMs?: number;
  /** Extra tries after a 429 / 5xx / network error (default 2). Set 0 to disable. */
  maxRetries?: number;
  /** First wait before a retry in ms; doubles each time (default 800). Retry-After is honoured up to 10 s. */
  retryBaseMs?: number;
}

function withTimeout(ms: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  const any = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  return any ? any([timeout, signal]) : timeout;
}

// ---------- small, typed readers for untrusted provider JSON (no `any`) ----------
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const field = (v: unknown, key: string): unknown => (isObj(v) ? v[key] : undefined);
const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : undefined);

// ---------- retries for rate limits and temporary outages ----------
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error("aborted"));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason ?? new Error("aborted")); }, { once: true });
  });

function retryAfterMs(res: Response): number | null {
  const s = Number(res.headers.get("retry-after"));
  return Number.isFinite(s) && s > 0 ? Math.min(s * 1000, 10_000) : null;
}

async function postWithRetry(
  url: string, init: RequestInit, cfg: Config, who: string, signal?: AbortSignal,
): Promise<unknown> {
  const retries = Math.max(0, cfg.maxRetries ?? 2);
  const base = cfg.retryBaseMs ?? 800;
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= retries;
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: withTimeout(cfg.timeoutMs ?? 60_000, signal) });
    } catch (e) {
      // Network error or timeout. Never retry after the caller aborted.
      if (last || signal?.aborted) throw e;
      await sleep(base * 2 ** attempt, signal);
      continue;
    }
    if (res.ok) return res.json();
    if (!last && RETRYABLE.has(res.status)) {
      await sleep(retryAfterMs(res) ?? base * 2 ** attempt, signal);
      continue;
    }
    const body = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`${who} request failed (${res.status}) ${body}`);
  }
}

export function openAiClient(cfg: Config): LlmClient {
  const base = (cfg.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
  return {
    async complete({ system, user, jsonSchema, signal }) {
      const json = await postWithRetry(`${base}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({
          model: cfg.model,
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
          response_format: { type: "json_schema", json_schema: { name: "scope_extraction", strict: true, schema: jsonSchema } },
        }),
      }, cfg, "OpenAI", signal);
      const message = field(first(field(json, "choices")), "message");
      if (field(message, "refusal")) throw new Error("The model refused the request");
      const content = field(message, "content");
      if (typeof content !== "string") throw new Error("OpenAI returned no content");
      return content;
    },
  };
}

export function geminiClient(cfg: Config): LlmClient {
  const base = (cfg.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
  return {
    async complete({ system, user, jsonSchema, signal }) {
      const json = await postWithRetry(`${base}/models/${encodeURIComponent(cfg.model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { temperature: 0, responseMimeType: "application/json", responseJsonSchema: jsonSchema },
        }),
      }, cfg, "Gemini", signal);
      const blockReason = field(field(json, "promptFeedback"), "blockReason");
      if (blockReason) throw new Error(`Blocked by the model (${String(blockReason)})`);
      const parts = field(field(first(field(json, "candidates")), "content"), "parts");
      // Thinking models can return "thought" parts; only the answer parts are JSON.
      const out = (Array.isArray(parts) ? parts : [])
        .filter((p) => field(p, "thought") !== true)
        .map((p) => { const t = field(p, "text"); return typeof t === "string" ? t : ""; })
        .join("");
      if (!out) {
        const reason = field(first(field(json, "candidates")), "finishReason");
        throw new Error(`Gemini returned no content${typeof reason === "string" ? ` (${reason})` : ""}`);
      }
      return out;
    },
  };
}

// Reads LLM_PROVIDER ("openai" | "gemini"), LLM_API_KEY, LLM_MODEL and optionally LLM_BASE_URL. Server-side only.
export function createClientFromEnv(env: Record<string, string | undefined> = process.env): LlmClient {
  const { LLM_PROVIDER: provider, LLM_API_KEY: apiKey, LLM_MODEL: model, LLM_BASE_URL: baseUrl } = env;
  if (!provider || !apiKey || !model) throw new Error("Set LLM_PROVIDER, LLM_API_KEY and LLM_MODEL");
  if (provider === "openai") return openAiClient({ apiKey, model, baseUrl: baseUrl || undefined });
  if (provider === "gemini") return geminiClient({ apiKey, model, baseUrl: baseUrl || undefined });
  throw new Error(`Unknown LLM_PROVIDER "${provider}"`);
}
