// Prints the exact model names your Gemini key can use with our code.
// Run:  npx tsx --env-file=.env.local list-models.ts
(async () => {
  const key = process.env.LLM_API_KEY;
  if (!key) { console.log("LLM_API_KEY is not set. Run this from the folder that contains .env.local"); return; }
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
    headers: { "x-goog-api-key": key },
  });
  if (!res.ok) { console.log(`Request failed (${res.status}):`, (await res.text()).slice(0, 300)); return; }
  const json = (await res.json()) as { models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] };
  const usable = (json.models ?? []).filter((m) => m.supportedGenerationMethods?.includes("generateContent"));
  console.log("Copy ONE of these into LLM_MODEL (the part after 'models/'):\n");
  for (const m of usable) console.log(`  ${m.name.replace(/^models\//, "")}    (${m.displayName ?? ""})`);
  if (!usable.length) console.log("No models found for this key.");
})().catch((e) => console.log("Error:", e instanceof Error ? e.message : e));
