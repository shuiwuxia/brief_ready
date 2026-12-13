import { OWNERSHIP_SET, PRIORITY_WEIGHT, STANDARD_DECISIONS, STATE_CREDIT } from "./constants";
import type { DecisionId, DecisionState, Readiness, VagueTerm, VerifiedItem } from "./types";

const BLOCKED_CAP = 59;

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

export function coverageScore(decisions: readonly DecisionState[]): number {
  let earned = 0;
  let total = 0;
  for (const decision of STANDARD_DECISIONS) {
    const weight = PRIORITY_WEIGHT[decision.priority];
    const state = decisions.find((d) => d.id === decision.id)?.state ?? "missing";
    earned += weight * STATE_CREDIT[state];
    total += weight;
  }
  return total === 0 ? 0 : earned / total;
}

export function clarityScore(vagueTerms: readonly VagueTerm[], items: readonly VerifiedItem[]): number {
  const mentioned = items.filter((i) => i.status === "confirmed" || i.status === "unclear").length;
  return 1 - Math.min(1, vagueTerms.length / Math.max(1, mentioned));
}

export function ownershipScore(decisions: readonly DecisionState[]): number {
  const settled = OWNERSHIP_SET.filter((id) => decisions.some((d) => d.id === id && d.state === "settled"));
  return settled.length / OWNERSHIP_SET.length;
}

function unresolvedBlockers(decisions: readonly DecisionState[]): DecisionId[] {
  return STANDARD_DECISIONS
    .filter((d) => d.priority === "blocker")
    .filter((d) => decisions.find((s) => s.id === d.id)?.state !== "settled")
    .map((d) => d.id);
}

function labelFor(score: number, blocked: boolean): Readiness["label"] {
  if (blocked) return "Blocked";
  if (score >= 80) return "Ready";
  if (score >= 60) return "Almost ready";
  return "Not ready";
}

export function computeReadiness(
  decisions: readonly DecisionState[], vagueTerms: readonly VagueTerm[], items: readonly VerifiedItem[],
): Readiness {
  const coverage = coverageScore(decisions);
  const clarity = clarityScore(vagueTerms, items);
  const ownership = ownershipScore(decisions);
  const raw = Math.round(100 * (0.5 * coverage + 0.3 * clarity + 0.2 * ownership));
  const blockers = unresolvedBlockers(decisions);
  const blocked = blockers.length > 0;
  const score = blocked ? Math.min(raw, BLOCKED_CAP) : raw;
  return {
    score,
    label: labelFor(score, blocked),
    breakdown: { coverage: round4(coverage), clarity: round4(clarity), ownership: round4(ownership) },
    unresolvedBlockers: blockers,
  };
}
