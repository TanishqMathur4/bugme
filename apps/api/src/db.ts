import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import { logError } from "./log.js";

export type Database = pg.Pool;

export function connect(connectionString: string, options?: string): Database {
  const pool = new pg.Pool({
    connectionString,
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
    ...(options ? { options } : {}),
  });
  // Without a listener, losing an idle connection would stop the process.
  pool.on("error", (error) => logError(error, { source: "postgres" }));
  return pool;
}

// Works from both src/ and dist/.
const migrationsFolder = new URL("../migrations/", import.meta.url);

/** Runs the SQL files that have not run yet, in name order, all or nothing. */
export async function migrate(db: Database): Promise<void> {
  const files = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    // Makes a second migration started at the same time wait for this one.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('bugme_migrations'))");
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)");
    const { rows } = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const done = new Set(rows.map((row) => row.name));
    for (const file of files) {
      if (done.has(file)) continue;
      await client.query(await readFile(new URL(file, migrationsFolder), "utf8"));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
