import { preScan, toSegments, MAX_INPUT_CHARS } from "./prescan";

interface Case {
  name: string;
  input: string;
  find?: string[];      // terms that MUST be found (case-insensitive)
  notFind?: string[];   // terms that must NOT be found
  dates?: number;       // expected number of explicit dates
  money?: number;       // expected number of explicit money values
  knownGap?: boolean;   // a limitation we know about; reported, not counted as a failure
}

const cases: Case[] = [
  // ---- Word boundaries ----
  { name: "partial words must not match", input: "The simplest fastidious plan has nicely cleaned data and a modernist feel",
    notFind: ["simple", "fast", "nice", "clean", "modern"] },
  { name: "word inside other words (some / something, best / bestow)", input: "Please bestow something upon the cooler team", notFind: ["best", "cool", "some"] },
  { name: "etc inside a longer word", input: "We use etcd and the etcetera library", notFind: ["etc"] },

  // ---- Case, punctuation, spacing ----
  { name: "ALL CAPS and shouting", input: "NEED IT ASAP!!! MAKE IT MODERN AND CLEAN", find: ["asap", "modern", "clean"] },
  { name: "punctuation glued to words", input: "(modern),'simple';fast—and \"clean\"", find: ["modern", "simple", "fast", "clean"] },
  { name: "tabs, newlines and double spaces inside phrases", input: "It should be easy\t\tto   manage\nand as\nsoon  as possible", find: ["easy to manage", "as soon as possible"] },
  { name: "hyphen, space and no-space variants", input: "user-friendly, user friendly, USER-FRIENDLY, userfriendly", find: ["user-friendly", "user friendly"] },
  { name: "curly vs straight apostrophe", input: "We\u2019ll see how it goes. We'll see later.", find: ["we\u2019ll see", "we'll see"] },

  // ---- Real-world messy messages ----
  { name: "WhatsApp style with emoji", input: "hey bro 😄 need a cool site asap 🔥🔥 something like zomato but cheaper lol", find: ["cool", "asap", "something like zomato but", "cheaper"] },
  { name: "Hinglish", input: "Bhai ek simple website chahiye jaldi, modern look ke saath, budget kam hai", find: ["simple", "modern"] },
  { name: "Slack thread with quotes and mentions", input: "@priya: > Can we make it pop?\n> Also quick turnaround pls.\nI'd say ideally by next week, might need more.", find: ["quick turnaround", "ideally", "next week", "might"] },
  { name: "Email with signature noise", input: "Hi team,\n\nWe need a clean, minimal dashboard.\n\nThanks,\nRaj\nSent from my iPhone", find: ["clean", "minimal"] },

  // ---- Dates ----
  { name: "many date formats (weekday deadlines count as dates given)", input: "Kickoff 2026-03-01, review 05/04/2026, launch 15th March 2026, demo March 20, call on Friday?", dates: 5 },
  { name: "relative deadlines with numbers are real dates", input: "Deliver in 2 weeks or within 10 days", dates: 2 },
  { name: "weekday deadlines", input: "Send it by Friday and finish before next Monday", dates: 2 },
  { name: "quarter names", input: "Ship in Q3, not Q4", dates: 2 },
  { name: "vague time must NOT count as a date", input: "Soon, maybe next month or in a few days", dates: 0, find: ["soon", "next month", "in a few days"] },
  { name: "month word 'may' as a verb", input: "It may take time and we may need help", dates: 0 },

  // ---- Money ----
  { name: "currency formats", input: "Budget $5,000, or Rs. 50000, or ₹ 5k, or INR 10 lakh, or 2 crore rupees", money: 5 },
  { name: "Indian digit grouping", input: "Total cost ₹5,00,000 including taxes", money: 1 },
  { name: "words, not numbers", input: "Budget is flexible but we want it affordable and low cost", money: 0, find: ["flexible", "affordable", "low cost"] },
  { name: "plain numbers are not money", input: "We have 5000 users and 3 admins", money: 0 },

  // ---- Reference patterns ----
  { name: "'like X but' variants", input: "Build an app like Uber but for pets. Also similar to Airbnb, same as our old site.", find: ["like uber but", "similar to", "same as", "our old"] },
  { name: "lowercase brand after 'like' is not matched", input: "I like pizza and would like cake", notFind: ["like pizza"] },

  // ---- Overlaps ----
  { name: "overlapping phrases keep the longest", input: "easy to manage, easy to use, easy", find: ["easy to manage", "easy to use", "easy"] },
  { name: "same term many times", input: "modern modern modern", find: ["modern"] },

  // ---- Things regex cannot do (known gaps) ----
  { name: "spaced-out or dotted ASAP", input: "Need it A.S.A.P and a.s.a.p", find: ["a.s.a.p"], knownGap: true },
  { name: "misspellings", input: "Need a moder and simpel site assap", find: ["modern", "simple", "asap"], knownGap: true },
  { name: "vague but not in the list (LLM must catch these)", input: "Integrate with our CRM and make it feel premium-ish", find: ["feel premium"], knownGap: true },
  { name: "negation", input: "We do NOT want anything modern", notFind: ["modern"], knownGap: true },

  // ---- Edge input ----
  { name: "empty and whitespace only", input: "   \n\t  ", find: [] },
  { name: "unicode and RTL text", input: "نحتاج موقع modern وسريع ASAP 你好 simple", find: ["modern", "asap", "simple"] },
  { name: "HTML or markdown pasted in", input: "<p>Need a <b>modern</b> site</p>\n**ASAP** please", find: ["modern", "asap"] },
];

let pass = 0, fail = 0, gaps = 0;
for (const c of cases) {
  const r = preScan(c.input);
  const found = r.matches.map((m) => m.term.toLowerCase().replace(/\s+/g, " "));
  const problems: string[] = [];

  for (const t of c.find ?? []) if (!found.includes(t.toLowerCase())) problems.push(`missing "${t}"`);
  for (const t of c.notFind ?? []) if (found.some((f) => f.includes(t.toLowerCase()))) problems.push(`wrongly matched "${t}"`);
  if (c.dates !== undefined && r.explicit.dates.length !== c.dates) problems.push(`dates: expected ${c.dates}, got ${r.explicit.dates.length} [${r.explicit.dates.map((d) => d.text).join(" | ")}]`);
  if (c.money !== undefined && r.explicit.money.length !== c.money) problems.push(`money: expected ${c.money}, got ${r.explicit.money.length} [${r.explicit.money.map((d) => d.text).join(" | ")}]`);

  // Invariants that must hold for EVERY input
  for (const m of r.matches) if (c.input.slice(m.start, m.end) !== m.term) problems.push(`position mismatch for "${m.term}"`);
  for (let i = 1; i < r.matches.length; i++) if (r.matches[i].start < r.matches[i - 1].end) problems.push("overlapping matches");
  if (toSegments(c.input, r.matches).map((s) => s.text).join("") !== c.input) problems.push("segments do not rebuild the text");

  if (problems.length === 0) { pass++; console.log(`PASS  ${c.name}`); }
  else if (c.knownGap) { gaps++; console.log(`GAP   ${c.name}  (known limit) -> ${problems.join("; ")}`); }
  else { fail++; console.log(`FAIL  ${c.name}\n        ${problems.join("\n        ")}\n        found: ${found.join(", ")}`); }
}

// ---- Performance and safety ----
const big = "We need a modern, simple and fast site ASAP, budget flexible. ".repeat(Math.floor(MAX_INPUT_CHARS / 62));
let t0 = performance.now(); preScan(big); const ms = performance.now() - t0;
console.log(`${ms < 200 ? "PASS" : "FAIL"}  ${big.length} chars scanned in ${ms.toFixed(1)} ms (limit 200 ms)`);
if (ms >= 200) fail++; else pass++;

const nasty = "a ".repeat(4000) + "easy " + "to ".repeat(3000);
t0 = performance.now(); preScan(nasty); const ms2 = performance.now() - t0;
console.log(`${ms2 < 200 ? "PASS" : "FAIL"}  repeated-word input scanned in ${ms2.toFixed(1)} ms (regex backtracking check)`);
if (ms2 >= 200) fail++; else pass++;

let threw = false; try { preScan("x".repeat(MAX_INPUT_CHARS + 1)); } catch { threw = true; }
console.log(`${threw ? "PASS" : "FAIL"}  oversize input is rejected`); threw ? pass++ : fail++;

console.log(`\n${pass} passed, ${fail} failed, ${gaps} known gaps`);
process.exitCode = fail ? 1 : 0;