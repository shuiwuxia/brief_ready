// Vague-term lexicon for the BriefReady pre-scan.
// To add a term, put it in a `words` list. Spaces match any whitespace, hyphens match "-" or a space.
// Use `pattern` (raw regex source) only when a word list is not enough.

export type VagueCategory =
  | "time" | "relative-date" | "style" | "usability" | "quality"
  | "quantity" | "effort" | "budget" | "reference" | "open-ended" | "hedge";

export interface LexiconEntry {
  id: string;
  category: VagueCategory;
  words?: string[];
  pattern?: string;
  flags?: string; // default "i"
  reason: string;
  question: string;
}

export const LEXICON: LexiconEntry[] = [
  {
    id: "time-urgency", category: "time",
    words: ["asap", "as soon as possible", "urgent", "urgently", "immediately", "right away",
      "quickly", "soon", "shortly", "at the earliest", "quick turnaround", "fast turnaround", "rush"],
    reason: "Urgency with no actual date. The client and the builder will picture different deadlines.",
    question: "What is the exact delivery date, and is there anything that makes that date fixed (event, launch, contract)?",
  },
  {
    id: "time-relative", category: "relative-date",
    words: ["next week", "next month", "this week", "this month", "end of the week", "end of the month",
      "end of the quarter", "end of the year", "in a few days", "in a few weeks", "couple of days",
      "couple of weeks", "few days", "few weeks", "few months"],
    reason: "Relative date. It depends on when the message was written, so it is not a real deadline yet.",
    question: "Can you give the deadline as a calendar date (DD/MM/YYYY)?",
  },
  {
    id: "style-look", category: "style",
    words: ["modern", "clean", "sleek", "minimal", "minimalist", "elegant", "professional", "premium",
      "polished", "attractive", "beautiful", "stylish", "fresh", "cool", "nice", "look and feel",
      "high-end", "eye-catching", "trendy"],
    reason: "Subjective style word. It has no single meaning, so it cannot be built or tested.",
    question: "Can you share 2 or 3 example websites or apps whose look you like, and say what you like about them?",
  },
  {
    id: "usability", category: "usability",
    words: ["simple", "easy", "easy to use", "easy to manage", "easy to navigate", "easy to maintain",
      "intuitive", "user-friendly", "seamless", "smooth", "hassle-free", "straightforward", "effortless"],
    reason: "Ease-of-use claim with no measurable test. 'Easy to manage' may hide an admin panel or CMS.",
    question: "Who will use this day to day, and what are the 3 most common things they need to do?",
  },
  {
    id: "quality", category: "quality",
    words: ["fast", "robust", "secure", "reliable", "scalable", "high-performance", "high quality",
      "top-notch", "world-class", "state of the art", "cutting-edge", "optimized", "optimised",
      "lightweight", "best", "better", "good", "powerful", "flexible", "faster", "easier", "simpler", "cleaner", "smoother", "smarter"],
    reason: "Quality word with no target number or standard to check it against.",
    question: "What should 'fast' or 'secure' mean here in numbers or standards (for example page load time, number of users, compliance)?",
  },
  {
    id: "quantity", category: "quantity",
    words: ["a lot of", "lots of", "loads of", "plenty of", "many", "several", "various", "numerous",
      "multiple", "a few", "a couple of", "huge", "large number of", "big", "small"],
    reason: "Vague amount. A few could be 3 or 30, and that changes the work.",
    question: "Roughly how many (users, pages, products, languages) should this support at launch and in a year?",
  },
  {
    id: "effort", category: "effort",
    words: ["quick fix", "small change", "minor tweak", "tiny", "trivial", "basic", "standard", "typical",
      "usual", "normal", "regular"],
    pattern: "\\bjust\\s+(?:a|an|some|need|want|add|make)\\b",
    reason: "Downplays the effort or assumes a shared idea of 'standard'. Often hides real work.",
    question: "Can you list exactly what is included in the basic or standard version?",
  },
  {
    id: "budget", category: "budget",
    words: ["cheap", "affordable", "low cost", "low-cost", "budget-friendly", "reasonable", "reasonably priced",
      "tight budget", "flexible budget", "competitive price", "cost-effective", "cheaper", "less expensive"],
    reason: "Budget described in words, not a number. It cannot be quoted against.",
    question: "What is the budget range, and is it fixed or flexible?",
  },
  {
    id: "reference-existing", category: "reference",
    words: ["our existing", "our current", "our old", "our systems", "our system", "our tools", "the existing",
      "the current system", "similar to", "same as", "same way as", "as before", "like before"],
    reason: "Points to something the builder has not seen. Scope depends on what it actually is.",
    question: "Can you share access, a link or screenshots of the existing system or example you mean?",
  },
  {
    id: "reference-like", category: "reference", flags: "g",
    pattern: "\\b(?:[Ss]omething\\s+)?[Ll]ike\\s+(?:an?\\s+|the\\s+)?[A-Z][\\w.]*(?:\\s+but\\b)?",
    reason: "Comparison to another product. It does not say which features are wanted.",
    question: "Which specific features of that product do you want, and which do you not need?",
  },
  {
    id: "reference-like-but", category: "reference",
    pattern: "\\b(?:something\\s+)?like\\s+(?:an?\\s+|the\\s+)?\\w+\\s+but\\b",
    reason: "Comparison to another product. It does not say which features are wanted.",
    question: "Which specific features of that product do you want, and which do you not need?",
  },
  {
    id: "open-ended", category: "open-ended",
    words: ["and so on", "and more", "and similar", "and stuff", "things like", "among others",
      "whatever", "anything else", "as needed", "as required", "where necessary", "tbd", "tbc",
      "to be decided"],
    pattern: "\\betc\\b\\.?",
    reason: "Open-ended list. The real scope is whatever the client has in mind but did not write.",
    question: "Can you list everything that is included? Anything not on the list will be treated as out of scope.",
  },
  {
    id: "hedge", category: "hedge",
    words: ["ideally", "if possible", "maybe", "perhaps", "might", "probably", "would be nice",
      "nice to have", "we'll see", "not sure", "not sure yet", "possibly", "hopefully"],
    reason: "Hedged wording. It is unclear whether this is a requirement or just a wish.",
    question: "Is this a must-have for launch, a nice-to-have, or out of scope?",
  },
];