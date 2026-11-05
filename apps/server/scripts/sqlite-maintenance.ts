import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import lockfile from "proper-lockfile";
import { loadServerEnv } from "../src/config/env.js";
import {
  backupData,
  migrateFromJson,
  restoreData,
  verifySqlite,
} from "../src/database/maintenance/migration.js";
import { closeSqlite } from "../src/database/sqlite-connection.js";

const { dataRoot: root, localStorageRoot: storageRoot, port } = loadServerEnv();
const command = process.argv[2] ?? "verify";
const { stdout } = await promisify(execFile)("ps", [
  "-ax",
  "-o",
  "pid=,command=",
]);
for (const line of stdout.split("\n")) {
  if (!/(?:tsx|node).*\bsrc\/(?:server|worker)\.ts\b/.test(line)) continue;
  const pid = Number(line.trim().split(/\s/)[0]);
  if (!pid || pid === process.pid) continue;
  const cwd = await promisify(execFile)("lsof", [
    "-a",
    "-p",
    String(pid),
    "-d",
    "cwd",
    "-Fn",
  ]).catch(() => ({ stdout: "" }));
  if (cwd.stdout.includes(resolve(root, "..")))
    throw new Error(
      `Stop Loomic API/Worker before data maintenance (PID ${pid})`,
    );
}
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
  else if (command === "restore" && process.argv[3])
    result = await restoreData(root, resolve(process.argv[3]), storageRoot);
  else
    throw new Error(
      "Usage: sqlite-maintenance.ts migrate|verify|backup|restore <backup-directory>",
    );
  console.log(JSON.stringify(result, null, 2));
} finally {
  closeSqlite();
  await release();
}
