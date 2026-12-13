// Postgres access. The app works without a database: features that need one
// (client answer links) report "not configured" instead of failing.
import { SCHEMA_STATEMENTS } from "./schema";

export interface Db {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

let override: Db | null | undefined; // tests only
let pool: Db | null = null;
const ready = new WeakMap<Db, Promise<void>>();

/** Tests inject a database (or null for "not configured"). Pass undefined to reset. */
export function setDbForTests(db: Db | null | undefined): void {
  override = db;
}

export function dbConfigured(): boolean {
  if (override !== undefined) return override !== null;
  return Boolean(process.env.DATABASE_URL?.trim());
}

async function ensureSchema(db: Db): Promise<void> {
  let p = ready.get(db);
  if (!p) {
    p = (async () => {
      for (const stmt of SCHEMA_STATEMENTS) await db.query(stmt);
    })();
    ready.set(db, p);
    p.catch(() => ready.delete(db)); // retry on the next call if setup failed
  }
  return p;
}

/** Returns a ready database, or null when none is configured. Throws if configured but unreachable. */
export async function getDb(): Promise<Db | null> {
  if (override !== undefined) {
    if (override === null) return null;
    await ensureSchema(override);
    return override;
  }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!pool) {
    const { Pool } = await import("pg");
    const p = new Pool({
      connectionString: url,
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 6_000,
      statement_timeout: 8_000,
      query_timeout: 8_000,
    });
    p.on("error", (e) => console.warn("[db] idle client error:", e.message));
    pool = p as unknown as Db;
  }
  await ensureSchema(pool);
  return pool;
}

/** For /api/health: never throws. */
export async function dbStatus(): Promise<"connected" | "not-configured" | "error"> {
  if (!dbConfigured()) return "not-configured";
  try {
    const db = await getDb();
    if (!db) return "not-configured";
    await db.query("SELECT 1");
    return "connected";
  } catch (e) {
    console.warn("[db] health check failed:", e instanceof Error ? e.message : e);
    return "error";
  }
}
