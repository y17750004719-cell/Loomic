import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import lockfile from "proper-lockfile";
import { loadServerEnv } from "../src/config/env.js";
import { clearProjectData } from "../src/database/maintenance/clear-projects.js";
import {
  backupData,
  migrateFromJson,
  restoreData,
  verifySqlite,
} from "../src/database/maintenance/migration.js";
import { assertServicesStopped } from "../src/database/maintenance/services-stopped.js";
import { closeSqlite } from "../src/database/sqlite-connection.js";

const { dataRoot: root, localStorageRoot: storageRoot, port } = loadServerEnv();
const command = process.argv[2] ?? "verify";
await assertServicesStopped(root, port);
await mkdir(root, { recursive: true, mode: 0o700 });
const release = await lockfile.lock(`${root}.maintenance`, {
  realpath: false,
  lockfilePath: `${root}.maintenance.lock`,
  retries: 0,
  stale: 30_000,
});
try {
  let result: unknown;
  if (command === "migrate")
    result = await migrateFromJson(
      root,
      undefined,
      storageRoot,
      `http://localhost:${port}`,
    );
  else if (command === "verify")
    result = await verifySqlite(root, undefined, storageRoot);
  else if (command === "backup")
    result = { backup: await backupData(root, undefined, storageRoot) };
  else if (command === "clear-projects")
    result = await clearProjectData(root, storageRoot);
  else if (command === "restore" && process.argv[3])
    result = await restoreData(root, resolve(process.argv[3]), storageRoot);
  else
    throw new Error(
      "Usage: sqlite-maintenance.ts migrate|verify|backup|clear-projects|restore <backup-directory>",
    );
  console.log(JSON.stringify(result, null, 2));
} finally {
  closeSqlite();
  await release();
}
