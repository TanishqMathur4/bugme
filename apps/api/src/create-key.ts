import { connect } from "./db.js";
import { readDatabaseUrl, readOrExit } from "./env.js";
import { createSecretKey } from "./store.js";

// Makes a secret key for reading a project's reports. Usage: key:create "Project name"
const project = process.argv[2];
if (!project) {
  console.error('Name the project, such as: key:create "Demo"');
  process.exit(1);
}
const db = connect(readOrExit(readDatabaseUrl));
try {
  const key = await createSecretKey(db, project, ["reports:read"]);
  if (key) {
    console.error("Copy this key now. It is not shown again, and it must stay on your server:");
    console.log(key); // alone on stdout, so a script can read it
  } else {
    console.error(`There is no project named ${project}.`);
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
