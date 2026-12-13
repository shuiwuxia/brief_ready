// Hide email addresses and phone numbers from the model, then put them back in its answer so
// Stage 3 can still verify quotes against the ORIGINAL text.
// Only emails and phone numbers are handled; names and addresses are NOT hidden.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// Digits with spaces, dots, dashes or brackets; kept only if it has 9-15 digits (so dates like
// 30/06/2027, years, prices like $15,000 and short numbers are left alone).
const PHONE = /(?<![\w@/.-])\+?\(?\d[\d\s().-]{6,}\d(?![\w/])/g;

export interface Masked {
  text: string;
  /** token -> original, e.g. "[email 1]" -> "jo@example.com" */
  tokens: Map<string, string>;
  counts: { emails: number; phones: number };
}

const digitCount = (s: string) => (s.match(/\d/g) ?? []).length;

export function maskPII(text: string): Masked {
  const tokens = new Map<string, string>();
  const byValue = new Map<string, string>();
  const counts = { emails: 0, phones: 0 };

  const tokenFor = (value: string, kind: "email" | "phone"): string => {
    const existing = byValue.get(value);
    if (existing) return existing;
    const n = kind === "email" ? ++counts.emails : ++counts.phones;
    const token = `[${kind} ${n}]`;
    tokens.set(token, value);
    byValue.set(value, token);
    return token;
  };

  let out = text.replace(EMAIL, (m) => tokenFor(m, "email"));
  out = out.replace(PHONE, (m) => {
    const digits = digitCount(m);
    if (digits < 9 || digits > 15) return m;
    const trimmed = m.replace(/[\s.-]+$/, "");
    return tokenFor(trimmed, "phone") + m.slice(trimmed.length);
  });
  return { text: out, tokens, counts };
}

/** Replace every token in a string with its original value. */
export function unmaskString(s: string, tokens: ReadonlyMap<string, string>): string {
  if (tokens.size === 0 || !s.includes("[")) return s;
  let out = s;
  for (const [token, value] of tokens) out = out.split(token).join(value);
  return out;
}

/** Deep-copy a JSON-like value, unmasking every string inside it. */
export function unmaskDeep<T>(value: T, tokens: ReadonlyMap<string, string>): T {
  if (tokens.size === 0) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return unmaskString(v, tokens);
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}
