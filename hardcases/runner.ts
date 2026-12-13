import { runAudit, type RunAuditResult } from "../pipeline";
import { assemble } from "../stage3/assemble";
import type { LlmClient } from "../extract";
import type { ExtractionResponse, PreScanResult } from "../stage3/types";
import type { HardCase } from "./cases";
import { judge, type CaseVerdict, type Level } from "./checks";
import { preScan } from "../prescan";

export interface RunRecord {
  caseId: string;
  repeat: number;
  ms: number;
  mode: "ok" | "degraded";
  attempts: number;
  errors: string[];
  extraction: ExtractionResponse | null;
  verdict: CaseVerdict;
}

export interface RunOptions { repeat?: number; delayMs?: number; onRecord?: (r: RunRecord) => void }

const NO_SCAN: PreScanResult = { matches: [], explicit: { dates: [], money: [] }, summary: { total: 0, hasDate: false, hasMoney: false } };
const safeScan = (text: string): PreScanResult => { try { return preScan(text); } catch { return NO_SCAN; } };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runCases(cases: readonly HardCase[], client: LlmClient, opts: RunOptions = {}): Promise<RunRecord[]> {
  const records: RunRecord[] = [];
  const repeat = Math.max(1, opts.repeat ?? 1);
  for (const c of cases) {
    for (let r = 1; r <= repeat; r++) {
      if (records.length > 0 && opts.delayMs) await sleep(opts.delayMs);
      const t0 = performance.now();
      let run: RunAuditResult;
      try {
        run = await runAudit(c.text, preScan(c.text), client); // Stage 1 throwing is recorded below
      } catch (e) {
        // runAudit should never throw; if it does, that is itself a failure worth recording.
        run = { audit: assemble({ originalText: c.text, preScan: safeScan(c.text), extraction: { items: [], vagueTerms: [], questions: [] } }),
          mode: "degraded", hidden: { emails: 0, phones: 0 }, attempts: 0, errors: [`THREW: ${e instanceof Error ? e.message : String(e)}`], extraction: null };
      }
      const record: RunRecord = {
        caseId: c.id, repeat: r, ms: Math.round(performance.now() - t0),
        mode: run.mode, attempts: run.attempts, errors: run.errors, extraction: run.extraction,
        verdict: judge(c, run),
      };
      records.push(record);
      opts.onRecord?.(record);
    }
  }
  return records;
}

/** Re-run Stage 3 + checks on saved model outputs (no API calls): for regressions and sharing. */
export function replay(cases: readonly HardCase[], saved: readonly RunRecord[]): RunRecord[] {
  return saved.flatMap((rec) => {
    const c = cases.find((x) => x.id === rec.caseId);
    if (!c) return [];
    const ex = rec.extraction ?? { items: [], vagueTerms: [], questions: [] };
    const run: RunAuditResult = {
      audit: assemble({ originalText: c.text, preScan: safeScan(c.text), extraction: ex }),
      mode: rec.mode, attempts: rec.attempts, errors: rec.errors, extraction: rec.extraction, hidden: { emails: 0, phones: 0 },
    };
    return [{ ...rec, verdict: judge(c, run) }];
  });
}

export function summarize(records: readonly RunRecord[]): { pass: number; warn: number; fail: number; stable: string[]; flaky: string[] } {
  const count = (l: Level) => records.filter((r) => r.verdict.level === l).length;
  const byCase = new Map<string, Set<Level>>();
  for (const r of records) byCase.set(r.caseId, (byCase.get(r.caseId) ?? new Set()).add(r.verdict.level));
  const flaky = [...byCase].filter(([, s]) => s.size > 1).map(([id]) => id);
  const stable = [...byCase].filter(([, s]) => s.size === 1).map(([id]) => id);
  return { pass: count("PASS"), warn: count("WARN"), fail: count("FAIL"), stable, flaky };
}

export function toMarkdown(records: readonly RunRecord[], cases: readonly HardCase[], meta: Record<string, string>): string {
  const s = summarize(records);
  const lines = [
    "# Stage 2 hard-case report", "",
    ...Object.entries(meta).map(([k, v]) => `- **${k}:** ${v}`),
    `- **Result:** ${s.pass} pass, ${s.warn} warn, ${s.fail} fail (${records.length} runs)`,
    s.flaky.length ? `- **Flaky (different results across repeats):** ${s.flaky.join(", ")}` : "- **Flaky:** none",
    "", "| Case | Result | Mode | Tries | Items | Conf. | Rejected | Reject rate | Score | ms |", "|---|---|---|---|---|---|---|---|---|---|",
    ...records.map((r) => {
      const m = r.verdict.metrics;
      return `| ${r.caseId}${r.repeat > 1 ? ` #${r.repeat}` : ""} | ${r.verdict.level} | ${m.mode} | ${m.attempts} | ${m.items} | ${m.confirmed} | ${m.rejected} | ${m.rejectRate} | ${m.score} ${m.label} | ${r.ms} |`;
    }),
    "", "## Findings", "",
  ];
  for (const r of records.filter((x) => x.verdict.findings.length > 0)) {
    const c = cases.find((x) => x.id === r.caseId);
    lines.push(`### ${r.caseId}${r.repeat > 1 ? ` #${r.repeat}` : ""}: ${r.verdict.level}`, `_${c?.why ?? ""}_`, "");
    for (const f of r.verdict.findings) lines.push(`- **${f.level}** \`${f.check}\`: ${f.detail}`);
    lines.push("");
  }
  return lines.join("\n");
}
