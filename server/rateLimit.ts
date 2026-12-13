// Fixed-window rate limiter. Uses Postgres when configured (shared across
// serverless instances) and falls back to per-instance memory. A database
// failure never blocks a visitor.
import { getDb } from "./db";

export interface RateResult { ok: boolean; remaining: number; retryAfterSec: number }

const memory = new Map<string, { bucket: number; hits: number }>();

function memoryHit(key: string, bucket: number): number {
  const cur = memory.get(key);
  const hits = cur && cur.bucket === bucket ? cur.hits + 1 : 1;
  memory.set(key, { bucket, hits });
  if (memory.size > 5000) for (const [k, v] of memory) if (v.bucket < bucket) memory.delete(k);
  return hits;
}

export function resetRateLimitMemory(): void {
  memory.clear();
}

export async function checkRate(key: string, limit: number, windowSec: number, nowMs = Date.now()): Promise<RateResult> {
  const bucket = Math.floor(nowMs / (windowSec * 1000));
  const retryAfterSec = Math.max(1, Math.ceil(((bucket + 1) * windowSec * 1000 - nowMs) / 1000));
  let hits: number | null = null;
  try {
    const db = await getDb();
    if (db) {
      const r = await db.query(
        `INSERT INTO rate_limits (key, bucket, hits) VALUES ($1, $2, 1)
         ON CONFLICT (key, bucket) DO UPDATE SET hits = rate_limits.hits + 1 RETURNING hits`,
        [key, bucket],
      );
      hits = Number(r.rows[0]?.hits);
      if (Math.random() < 0.01) void db.query("DELETE FROM rate_limits WHERE bucket < $1", [bucket - 2]).catch(() => {});
    }
  } catch {
    hits = null;
  }
  if (hits === null || !Number.isFinite(hits)) hits = memoryHit(key, bucket);
  return { ok: hits <= limit, remaining: Math.max(0, limit - hits), retryAfterSec };
}
