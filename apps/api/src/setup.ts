import { connect, migrate } from "./db.js";
import { readDatabaseUrl, readDemoRepo, readOrExit, readStorageOptions } from "./env.js";
import { prepareBucket } from "./storage.js";
import { hashKey } from "./store.js";

// Public, and only for the demo site on your own machine.
const DEMO_KEY = "pk_test_demo";
const DEMO_ORIGIN = "http://localhost:5173";

/** Creates the tables, the demo project and the local bucket. Safe to run again. */
async function setup(): Promise<void> {
  const { owner, repo } = readOrExit(readDemoRepo);
  const storage = readOrExit(readStorageOptions);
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
    // A real bucket is set up separately, because that needs more access than the API has.
    if (storage.local) await prepareBucket(storage);
    console.log(`Ready. Demo reports go to ${owner}/${repo}.`);
  } finally {
    await db.end();
  }
}

setup().catch((error: unknown) => {
  const refused = (error as { code?: string }).code === "ECONNREFUSED";
  if (refused) console.error("Could not reach Postgres or the local S3. Run: docker compose up -d postgres s3");
  else console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
