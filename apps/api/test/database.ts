import { randomUUID } from "node:crypto";
import { connect, migrate, type Database } from "../src/db.js";
import { readDatabaseUrl } from "../src/env.js";
import { hashKey } from "../src/store.js";

export const ORIGIN = "https://shop.example";

/** Creates tables in a schema of their own, so tests never touch other data in the database. */
export async function createTestDatabase(): Promise<{ db: Database; remove: () => Promise<void> }> {
  const url = process.env.TEST_DATABASE_URL ?? readDatabaseUrl({});
  const schema = `test_${randomUUID().replaceAll("-", "")}`;
  const admin = connect(url);
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
  } catch (error) {
    await admin.end();
    throw new Error("These tests need Postgres. Run: docker compose up -d postgres s3", { cause: error });
  }
  const db = connect(url, `-c search_path=${schema}`);
  await migrate(db);
  return {
    db,
    remove: async () => {
      await db.end();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    },
  };
}

/** Adds a project with one public key. */
export async function createProject(db: Database): Promise<{ id: string; key: string; repo: string }> {
  const key = `pk_test_${randomUUID()}`;
  const repo = `repo-${randomUUID()}`;
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO projects (name, allowed_origins, github_owner, github_repo)
     VALUES ($1, ARRAY[$2], 'Octocat', $1) RETURNING id`,
    [repo, ORIGIN],
  );
  const id = rows[0]?.id ?? "";
  await db.query("INSERT INTO api_keys (project_id, type, key_hash) VALUES ($1, 'public', $2)", [
    id,
    hashKey(key),
  ]);
  return { id, key, repo };
}
