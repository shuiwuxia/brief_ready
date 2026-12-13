import type { LlmClient } from "../extract";

export type Step = string | Error | ((args: CallArgs) => string | Promise<string>);
export interface CallArgs { system: string; user: string; jsonSchema: Record<string, unknown>; signal?: AbortSignal }

/** An LLM stand-in that replays scripted answers and records every call. */
export function scriptedClient(steps: Step[]): LlmClient & { calls: CallArgs[] } {
  const calls: CallArgs[] = [];
  return {
    calls,
    async complete(args) {
      calls.push(args);
      const step = steps[Math.min(calls.length - 1, steps.length - 1)];
      if (step === undefined) throw new Error("fake client: no scripted step");
      if (step instanceof Error) throw step;
      return typeof step === "function" ? step(args) : step;
    },
  };
}

export const WORKED_TEXT = "Need a simple, modern booking portal ASAP, should be fast and easy to manage.";

interface Answer {
  items: { category: string; statement: string; status: string; quote: string | null; reason: string; decisionId: string | null }[];
  vagueTerms: { quote: string; reason: string }[];
  questions: { text: string; priority: string; itemIndex: number | null; decisionId: string | null }[];
}

/** A well-behaved model answer for WORKED_TEXT (the prompt's own example). */
export const GOOD_ANSWER: Answer = {
  items: [
    { category: "deliverable", statement: "A booking portal", status: "confirmed", quote: "booking portal", reason: "", decisionId: null },
    { category: "date", statement: "Wants it urgently, no date given", status: "unclear", quote: "ASAP", reason: "No calendar date, so the deadline cannot be planned.", decisionId: "deadline" },
    { category: "constraint", statement: "Wants a modern look", status: "unclear", quote: "modern", reason: "Style is subjective.", decisionId: null },
    { category: "feature", statement: "Easy for the client to manage", status: "unclear", quote: "easy to manage", reason: "Not clear who manages what.", decisionId: "user-roles" },
  ],
  vagueTerms: [
    { quote: "simple", reason: "No measurable meaning for scope." },
    { quote: "modern", reason: "Subjective style word." },
    { quote: "ASAP", reason: "Urgency without a date." },
    { quote: "fast", reason: "No target such as load time." },
    { quote: "easy to manage", reason: "May hide an admin panel or CMS." },
  ],
  questions: [
    { text: "What is the exact launch date, and is it fixed by an event?", priority: "blocker", itemIndex: 1, decisionId: "deadline" },
    { text: "Who will manage the portal day to day?", priority: "scope", itemIndex: 3, decisionId: "user-roles" },
  ],
};

export const json = (v: unknown): string => JSON.stringify(v);

/** Deep clone + edit, so each test can break the good answer in one place. */
export function mutate(edit: (a: typeof GOOD_ANSWER) => void): typeof GOOD_ANSWER {
  const copy = structuredClone(GOOD_ANSWER);
  edit(copy);
  return copy;
}

/** Temporarily replace global fetch; returns the recorded requests. */
export function mockFetch(
  respond: (url: string, init: RequestInit) => Response | Promise<Response>,
): { requests: { url: string; init: RequestInit; body: unknown }[]; restore: () => void } {
  const original = globalThis.fetch;
  const requests: { url: string; init: RequestInit; body: unknown }[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const req = init ?? {};
    requests.push({ url, init: req, body: typeof req.body === "string" ? JSON.parse(req.body) : undefined });
    return respond(url, req);
  }) as typeof fetch;
  return { requests, restore: () => { globalThis.fetch = original; } };
}

export const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
