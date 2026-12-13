// Run:  npx tsx --env-file=.env.local try-stage2.ts            (uses the sample message)
//       npx tsx --env-file=.env.local try-stage2.ts mytext.txt (uses your own text file)
//       npx tsx try-stage2.ts --dry                            (no API call, only shows what would be sent)
import { readFileSync } from "node:fs";
import { preScan } from "./prescan";
import { extract } from "./extract";
import { createClientFromEnv } from "./providers";
import { buildUserPrompt } from "./prompt";

const SAMPLE = `Hi, we need a simple, modern booking portal for our clinic ASAP. Patients should be able to book online and it should be fast and easy to manage. Maybe payments later, like Practo but cheaper. Our current site is old, we'll send the logo. Budget is flexible.`;

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const file = args.find((a) => !a.startsWith("--"));
const text = file ? readFileSync(file, "utf8") : SAMPLE;

const norm = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, " ").trim();

(async () => {
  console.log("=== MESSAGE ===\n" + text + "\n");

  const scan = preScan(text);
  console.log("=== STAGE 1: pre-scan ===");
  scan.matches.forEach((m) => console.log(`  ${m.term}  [${m.category}]`));
  console.log(`  dates: ${scan.explicit.dates.map((d) => d.text).join(", ") || "none"} | money: ${scan.explicit.money.map((d) => d.text).join(", ") || "none"}\n`);

  if (dry) {
    console.log("=== DRY RUN: this is what the model would receive ===\n" + buildUserPrompt(text, scan));
    return;
  }

  console.log("=== STAGE 2: calling the model... ===");
  const result = await extract(text, scan, createClientFromEnv());
  if (!result.ok) {
    console.log(`FAILED after ${result.attempts} attempt(s):`);
    result.errors.forEach((e) => console.log("  - " + e));
    process.exitCode = 1;
    return;
  }

  const { items, vagueTerms, questions } = result.data;
  console.log(`OK after ${result.attempts} attempt(s)\n`);

  const inText = (q: string | null) => q !== null && norm(text).includes(norm(q));
  let fake = 0;

  console.log("--- ITEMS ---");
  items.forEach((it, i) => {
    const ok = it.quote === null || inText(it.quote);
    if (!ok) fake++;
    console.log(`${i}. [${it.status.toUpperCase()}] (${it.category}) ${it.statement}`);
    console.log(`     quote: ${it.quote === null ? "-" : JSON.stringify(it.quote)}  ${ok ? "" : "<<< NOT FOUND IN MESSAGE (Stage 3 will reject this)"}`);
    if (it.reason) console.log(`     why: ${it.reason}`);
    if (it.decisionId) console.log(`     decision: ${it.decisionId}`);
  });

  console.log("\n--- VAGUE TERMS (from the model) ---");
  vagueTerms.forEach((v) => {
    const ok = inText(v.quote);
    if (!ok) fake++;
    console.log(`  ${JSON.stringify(v.quote)} - ${v.reason}${ok ? "" : "  <<< NOT FOUND IN MESSAGE"}`);
  });

  console.log("\n--- QUESTIONS ---");
  questions.forEach((q) => console.log(`  [${q.priority}] ${q.text}  (item ${q.itemIndex ?? "-"}, decision ${q.decisionId ?? "-"})`));

  const counts = { confirmed: 0, unclear: 0, missing: 0 };
  items.forEach((i) => counts[i.status]++);
  console.log(`\n=== SUMMARY === confirmed ${counts.confirmed}, unclear ${counts.unclear}, missing ${counts.missing}, quotes not found in message: ${fake}`);
})().catch((e) => { console.error("Error:", e instanceof Error ? e.message : e); process.exitCode = 1; });
