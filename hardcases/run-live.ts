/**
 * Run the hard cases against the REAL model (Stage 2) and Stage 3.
 *
 *   npx tsx --env-file=.env.local hardcases/run-live.ts      (run from the project folder)
 *
 * Flags:
 *   --only a,b      run only these case ids
 *   --repeat 3      run each case N times (finds flaky behaviour)
 *   --delay 2000    ms between calls (avoid 429 rate limits; default 1500)
 *   --replay FILE   no API calls: re-judge a saved report's model outputs with the current code
 *   --list          print case ids and exit
 * Writes hardcases/reports/<timestamp>.json (raw model outputs) and .md (readable report).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createClientFromEnv } from "../providers";
import { HARD_CASES } from "./cases";
import { join } from "node:path";
import { replay, runCases, summarize, toMarkdown, type RunRecord } from "./runner";

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1] ?? "";
}

async function main(): Promise<void> {
  if (process.argv.includes("--list")) {
    for (const c of HARD_CASES) console.log(`${c.id.padEnd(24)} ${c.title}`);
    return;
  }
  const only = flag("only")?.split(",").map((s) => s.trim()).filter(Boolean);
  const cases = only ? HARD_CASES.filter((c) => only.includes(c.id)) : HARD_CASES;
  if (cases.length === 0) throw new Error(`No cases match --only ${only?.join(",")}`);

  const replayFile = flag("replay");
  let records: RunRecord[];
  const meta: Record<string, string> = { "Pre-scan": "prescan.ts (Stage 1)" };

  if (replayFile) {
    const saved = JSON.parse(readFileSync(replayFile, "utf8")) as { records: RunRecord[] };
    records = replay(cases, saved.records);
    meta.Mode = `replay of ${replayFile}`;
  } else {
    const client = createClientFromEnv();
    meta.Model = `${process.env.LLM_PROVIDER} / ${process.env.LLM_MODEL}`;
    records = await runCases(cases, client, {
      repeat: Number(flag("repeat") ?? 1) || 1,
      delayMs: Number(flag("delay") ?? 1500) || 0,
      onRecord: (r) => console.log(`${r.verdict.level.padEnd(4)} ${r.caseId}${r.repeat > 1 ? ` #${r.repeat}` : ""} (${r.ms} ms)${r.verdict.findings.map((f) => `\n       ${f.level} ${f.check}: ${f.detail}`).join("")}`),
    });
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = join(process.cwd(), "hardcases", "reports");
  mkdirSync(dir, { recursive: true });
  const base = join(dir, `${replayFile ? "replay-" : ""}${stamp}`);
  writeFileSync(`${base}.json`, JSON.stringify({ meta, records }, null, 2));
  writeFileSync(`${base}.md`, toMarkdown(records, cases, meta));

  const s = summarize(records);
  console.log(`\n${s.pass} pass, ${s.warn} warn, ${s.fail} fail. Report: ${base}.md`);
  process.exitCode = s.fail > 0 ? 1 : 0;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 2;
});
