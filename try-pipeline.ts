// Full pipeline on one message: Stage 1 -> Gemini (Stage 2) -> Stage 3 audit.
// Run:  npm run try                     (sample message)
//       npm run try -- mytext.txt       (your own text file)
import { readFileSync } from "node:fs";
import { auditMessage } from "./pipeline";
import { createClientFromEnv } from "./providers";

const SAMPLE = `Hi, we need a simple, modern booking portal for our clinic ASAP. Patients should be able to book online and it should be fast and easy to manage. Maybe payments later, like Practo but cheaper. Our current site is old, we'll send the logo. Budget is flexible.`;

const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
const text = file ? readFileSync(file, "utf8") : SAMPLE;

(async () => {
  const out = await auditMessage(text, createClientFromEnv());
  if (!out.ok) { console.log("Stage 1 refused the message:", out.error); process.exitCode = 1; return; }
  const { audit, mode, attempts, errors } = out.result;

  console.log(`=== MODEL: ${mode} after ${attempts} attempt(s) ${errors.length ? `| ${errors.join(" | ")}` : ""}\n`);
  console.log("=== ITEMS ===");
  for (const i of audit.items.filter((x) => x.source === "llm")) {
    const changed = i.status !== i.originalStatus ? `  (was ${i.originalStatus}: ${i.downgradeReason})` : "";
    console.log(`${i.id.padEnd(4)} [${i.status}] ${i.statement}${i.quote ? `  <- "${i.quote}"` : ""}${changed}`);
  }
  console.log(`\n=== REJECTED (${audit.rejected.length}) ===`);
  for (const r of audit.rejected) console.log(`${r.code}: ${r.kind} "${r.claimedQuote ?? r.statement}"`);
  console.log(`\n=== VAGUE TERMS ===\n${audit.vagueTerms.map((v) => `${v.term} [${v.source}]`).join(", ") || "none"}`);
  console.log(`\n=== QUESTIONS ===\n${audit.questions.map((q) => `${q.id} [${q.priority}] ${q.text}`).join("\n")}`);
  console.log(`\n=== READINESS: ${audit.readiness.score} ${audit.readiness.label} ${JSON.stringify(audit.readiness.breakdown)}\n`);
  console.log(audit.brief.markdown);
})().catch((e) => { console.error("Error:", e instanceof Error ? e.message : e); process.exitCode = 1; });
