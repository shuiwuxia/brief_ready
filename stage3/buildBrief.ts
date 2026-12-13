import {
  ALL_DECISIONS_SETTLED, BRIEF_NOTE, BRIEF_SECTIONS, BRIEF_TITLE, OPEN_DECISIONS_TITLE, TO_BE_CONFIRMED,
} from "./constants";
import { oneLine } from "./normalize";
import type { Brief, DecisionState, VerifiedItem } from "./types";

type Section = Brief["sections"][number];
type OpenDecision = Brief["openDecisions"][number];

/**
 * Only two kinds of item may enter the brief: LLM items still confirmed WITH a verified quote,
 * and points a person confirmed themselves (shown as "confirmed by you").
 */
function isBriefable(item: VerifiedItem): boolean {
  if (item.status !== "confirmed") return false;
  if (item.confirmedByUser !== undefined) return true;
  return item.source === "llm" && item.quote !== null;
}

function buildSections(items: readonly VerifiedItem[]): Section[] {
  const confirmed = items.filter(isBriefable);
  return BRIEF_SECTIONS.map(({ title, category }) => {
    const bullets = confirmed
      .filter((i) => i.category === category)
      .map((i) => i.confirmedByUser !== undefined
        ? { itemId: i.id, text: i.statement, quote: i.quote ?? "", byUser: true }
        : { itemId: i.id, text: i.statement, quote: i.quote ?? "" });
    return { title, bullets, toBeConfirmed: bullets.length === 0 };
  });
}

function buildOpenDecisions(decisions: readonly DecisionState[]): OpenDecision[] {
  const open: OpenDecision[] = [];
  for (const d of decisions) {
    if (d.state !== "settled") open.push({ id: d.id, label: d.label, state: d.state });
  }
  return open;
}

export const CONFIRMED_BY_YOU = "_(confirmed by you)_";

function bulletLine(bullet: Section["bullets"][number]): string {
  if (bullet.byUser) return `- ${oneLine(bullet.text)}  ${CONFIRMED_BY_YOU}`;
  // The quote is the client's own text; escape nothing but keep it on one line.
  return `- ${oneLine(bullet.text)}  _(client wrote: "${oneLine(bullet.quote)}")_`;
}

function sectionMarkdown(section: Section): string {
  const lines = section.toBeConfirmed ? [`- ${TO_BE_CONFIRMED}`] : section.bullets.map(bulletLine);
  return [`## ${section.title}`, ...lines].join("\n");
}

function openDecisionsMarkdown(open: readonly OpenDecision[]): string {
  const lines = open.length === 0
    ? [`- ${ALL_DECISIONS_SETTLED}`]
    : open.map((d) => `- ${d.label}: ${TO_BE_CONFIRMED}`);
  return [`## ${OPEN_DECISIONS_TITLE}`, ...lines].join("\n");
}

export function buildBrief(items: readonly VerifiedItem[], decisions: readonly DecisionState[]): Brief {
  const sections = buildSections(items);
  const openDecisions = buildOpenDecisions(decisions);
  const markdown = [
    `# ${BRIEF_TITLE}`,
    BRIEF_NOTE,
    ...sections.map(sectionMarkdown),
    openDecisionsMarkdown(openDecisions),
  ].join("\n\n") + "\n";
  return { sections, openDecisions, markdown };
}
