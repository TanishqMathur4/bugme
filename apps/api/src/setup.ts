import { connect, migrate } from "./db.js";
import { readDatabaseUrl, readDemoRepo, readOrExit } from "./env.js";
import { hashKey } from "./store.js";

// Public, and only for the demo site on your own machine.
const DEMO_KEY = "pk_test_demo";
const DEMO_ORIGIN = "http://localhost:5173";

/** Creates the tables and the demo project. Safe to run again. */
async function setup(): Promise<void> {
  const { owner, repo } = readOrExit(readDemoRepo);
  const db = connect(readOrExit(readDatabaseUrl));
  try {
    await migrate(db);
    // Leaves "enabled" alone, so the off switch stays off after a restart.
    await db.query(
      `WITH project AS (
         INSERT INTO projects (name, allowed_origins, github_owner, github_repo)
         VALUES ('Demo', ARRAY[$1], $2, $3)
         ON CONFLICT (name) DO UPDATE SET
           allowed_origins = EXCLUDED.allowed_origins,
           github_owner = EXCLUDED.github_owner,
           github_repo = EXCLUDED.github_repo
         RETURNING id
       )
       INSERT INTO api_keys (project_id, type, key_hash)
       SELECT id, 'public', $4 FROM project
       ON CONFLICT (key_hash) DO NOTHING`,
      [DEMO_ORIGIN, owner, repo, hashKey(DEMO_KEY)],
    );
    console.log(`Database ready. Demo reports go to ${owner}/${repo}.`);
  } finally {
    await db.end();
  }
}

setup().catch((error: unknown) => {
  const refused = (error as { code?: string }).code === "ECONNREFUSED";
  if (refused) console.error("Could not reach Postgres. Start it, or check DATABASE_URL in apps/api/.env.");
  else console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
