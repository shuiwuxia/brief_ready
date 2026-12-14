// Database schema. One statement per array entry so any Postgres driver can run it.
// Keep db/schema.sql identical (a test enforces it).
export const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS answer_links (
  id          text PRIMARY KEY,
  owner_hash  text NOT NULL,
  from_name   text NOT NULL DEFAULT '',
  questions   jsonb NOT NULL,
  answers     jsonb,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'revoked')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  answered_at timestamptz
)`,
  `CREATE INDEX IF NOT EXISTS answer_links_expires_idx ON answer_links (expires_at)`,
  `CREATE TABLE IF NOT EXISTS saved_briefs (
  user_hash  text NOT NULL,
  id         text NOT NULL,
  data       jsonb NOT NULL,
  updated_at bigint NOT NULL,
  PRIMARY KEY (user_hash, id)
)`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
  key    text NOT NULL,
  bucket bigint NOT NULL,
  hits   integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key, bucket)
)`,
];

/** The schema as one SQL file (what db/schema.sql contains). */
export const SCHEMA_SQL = SCHEMA_STATEMENTS.map((s) => s + ";").join("\n\n") + "\n";
