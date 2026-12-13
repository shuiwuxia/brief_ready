// A throwaway Postgres for local testing: `npm run dev:db`, then in another terminal
// DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres npm run dev
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

async function main() {
  const port = Number(process.env.DEV_DB_PORT ?? 5433);
  const db = await PGlite.create();
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1" });
  await server.start();
  console.log(`Dev database ready: postgres://postgres:postgres@127.0.0.1:${port}/postgres`);
  const stop = async () => { await server.stop(); await db.close(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
void main();
