// A stand-in for the Gemini API, for tests and offline demos only. It reads the client's text and
// returns extractions whose quotes are copied verbatim, so the real Stage 3 checks do their real job.
//   npm run dev:llm    then set LLM_PROVIDER=gemini LLM_API_KEY=x LLM_MODEL=fake LLM_BASE_URL=http://127.0.0.1:5555/v1beta
import { createServer } from "node:http";

const MONEY = /(₹|\$|€|£)\s?\d[\d,]*(\.\d+)?/;
const DATE = /\b\d{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/;
const DELIVERABLE = /\b(booking portal|website|web app|mobile app|online store|landing page|dashboard)\b/i;
const DELAY = Number(process.env.FAKE_DELAY_MS ?? 0);

interface Item { category: string; statement: string; status: string; quote: string | null; reason: string; decisionId: string | null }

export function fakeExtract(message: string, hints: string): object {
  const items: Item[] = [];
  const add = (i: Item) => { if (i.quote && message.includes(i.quote)) items.push(i); };
  const d = DELIVERABLE.exec(message);
  if (d) add({ category: "deliverable", statement: `A ${d[0].toLowerCase()}`, status: "confirmed", quote: d[0], reason: "", decisionId: null });
  const money = MONEY.exec(message);
  if (money) add({ category: "constraint", statement: `Budget is ${money[0]}`, status: "confirmed", quote: money[0], reason: "", decisionId: "budget" });
  const date = DATE.exec(message);
  if (date) add({ category: "date", statement: `Needed by ${date[0]}`, status: "confirmed", quote: date[0], reason: "", decisionId: "deadline" });
  else {
    const vague = /\b(ASAP|urgent(ly)?|soon|quickly)\b/i.exec(message);
    if (vague) add({ category: "date", statement: "Wants it quickly, no date given", status: "unclear", quote: vague[0], reason: "No calendar date.", decisionId: "deadline" });
  }
  const dm = /Decision maker: (.+)/.exec(message);
  if (dm?.[1] && !/not decided/i.test(dm[1])) add({ category: "responsibility", statement: `Decisions: ${dm[1]}`, status: "confirmed", quote: dm[1].trim(), reason: "", decisionId: "decision-maker" });
  const pf = /Platform: (.+)/.exec(message);
  if (pf?.[1] && !/not decided/i.test(pf[1])) add({ category: "constraint", statement: `Platforms: ${pf[1]}`, status: "confirmed", quote: pf[1].trim(), reason: "", decisionId: "platform" });
  const terms = [...hints.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "").filter((t) => t && message.includes(t)).slice(0, 6);
  return { items, vagueTerms: terms.map((t) => ({ quote: t, reason: "Subjective, no measurable meaning." })), questions: [] };
}

/** A stand-in for the scope-creep step: flags "can you also add X" requests, with the quote copied verbatim. */
export function fakeScope(message: string): object {
  const flags: { kind: string; quote: string; summary: string; refersTo: string | null }[] = [];
  const add = /\b(can|could) you (also )?add [^.?!\n]+/i.exec(message);
  if (add) flags.push({ kind: "addition", quote: add[0], summary: "Asks for something that was not agreed.", refersTo: null });
  if (/__FAKE_BAD_FLAG__/.test(message)) flags.push({ kind: "addition", quote: "a full payment gateway", summary: "Made-up request.", refersTo: null });
  return { flags };
}

function handle(body: string): { status: number; json: unknown } {
  let user = "";
  try {
    const parsed = JSON.parse(body) as { contents?: { parts?: { text?: string }[] }[] };
    user = parsed.contents?.[0]?.parts?.[0]?.text ?? "";
  } catch { return { status: 400, json: { error: { message: "bad json" } } }; }
  const m = /<client_message>\n([\s\S]*?)\n<\/client_message>/.exec(user);
  const hints = /<hints>([\s\S]*?)<\/hints>/.exec(user)?.[1] ?? "";
  const message = m?.[1] ?? "";
  if (/__FAKE_AI_DOWN__/.test(message)) return { status: 503, json: { error: { message: "fake outage" } } };
  const out = user.includes("<agreed_scope>") ? fakeScope(message) : fakeExtract(message, hints);
  return { status: 200, json: { candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] }, finishReason: "STOP" }] } };
}

export function startFakeLlm(port = Number(process.env.FAKE_LLM_PORT ?? 5555)) {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const out = handle(body);
      setTimeout(() => { res.writeHead(out.status, { "content-type": "application/json" }); res.end(JSON.stringify(out.json)); }, DELAY);
    });
  });
  server.listen(port, "127.0.0.1");
  return server;
}

if (require.main === module) {
  startFakeLlm();
  console.log(`Fake Gemini ready on http://127.0.0.1:${process.env.FAKE_LLM_PORT ?? 5555}/v1beta`);
}
