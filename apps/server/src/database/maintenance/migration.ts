import { createHash } from "node:crypto";
import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  writeFile,
} from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { CheckpointCodec } from "../../agent/persistence/checkpoint-codec.js";
import { isWithinRoot } from "../../lib/path-within.js";
import { REFERENCES, UNIQUE_KEYS } from "../records.js";
import { closeSqlite, getSqlite, sqlTable } from "../sqlite-connection.js";
import { GROUPS } from "../tables.js";

async function exists(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
export async function backupData(
  root: string,
  target = join(
    `${resolve(root)}-backups`,
    new Date().toISOString().replace(/[:.]/g, "-"),
  ),
  storageRoot = join(root, "storage"),
) {
  if (isWithinRoot(root, target))
    throw new Error("Backup must be outside the active data directory");
  if (isWithinRoot(storageRoot, target))
    throw new Error("Backup must be outside the active media directory");
  await mkdir(target, { recursive: true, mode: 0o700 });
  const destination = join(target, "data");
  if (await exists(destination))
    throw new Error("Backup destination already exists");
  await cp(root, destination, {
    recursive: true,
    errorOnExist: true,
    force: false,
    filter: (path) =>
      ![".database.lock", ".migration.lock"].includes(basename(path)),
  });
  const externalStorage = !isWithinRoot(root, storageRoot);
  if (externalStorage) {
    if (await exists(storageRoot))
      await cp(storageRoot, join(target, "external-storage"), {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
    else await mkdir(join(target, "external-storage"), { mode: 0o700 });
  }
  await writeFile(
    join(target, "manifest.json"),
    JSON.stringify({
      version: 1,
      root: resolve(root),
      created_at: new Date().toISOString(),
      complete: true,
      externalStorage,
      storageRoot: resolve(storageRoot),
    }),
    { mode: 0o600 },
  );
  return target;
}
export async function restoreData(
  root: string,
  backup: string,
  storageRoot = join(root, "storage"),
) {
  const manifest = JSON.parse(
    await readFile(join(backup, "manifest.json"), "utf8"),
  );
  if (
    manifest.version !== 1 ||
    !manifest.complete ||
    !(await exists(join(backup, "data")))
  )
    throw new Error("Incomplete backup");
  if (
    manifest.externalStorage &&
    !(await exists(join(backup, "external-storage")))
  )
    throw new Error("External media backup is missing");
  if (isWithinRoot(root, backup))
    throw new Error("Restore backup must be outside the active data directory");
  closeSqlite(root);
  let preservedStorage: string | undefined;
  if (manifest.externalStorage) {
    if (isWithinRoot(root, storageRoot))
      throw new Error(
        "Configure the external media directory before restoring this backup",
      );
    preservedStorage = `${resolve(storageRoot)}-before-restore-${Date.now()}`;
    if (await exists(storageRoot)) await rename(storageRoot, preservedStorage);
    await cp(join(backup, "external-storage"), storageRoot, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  }
  const preserved = `${resolve(root)}-before-restore-${Date.now()}`;
  if (await exists(root)) await rename(root, preserved);
  try {
    await cp(join(backup, "data"), root, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  } catch (error) {
    throw new Error(`Restore failed; previous data remains at ${preserved}`, {
      cause: error,
    });
  }
  return { restoredFrom: backup, preserved, preservedStorage };
}
export async function verifySqlite(
  root: string,
  storageRoot = join(root, "storage"),
) {
  const sql = getSqlite(root);
  const integrity = sql.pragma("integrity_check") as {
    integrity_check: string;
  }[];
  if (integrity.some((r) => r.integrity_check !== "ok"))
    throw new Error("SQLite integrity check failed");
  const counts: Record<string, number> = {};
  for (const table of Object.values(GROUPS).flat()) {
    counts[table] = (
      sql.prepare(`SELECT count(*) AS count FROM ${sqlTable(table)}`).get() as {
        count: number;
      }
    ).count;
    if (
      sql
        .prepare(
          `SELECT 1 FROM ${sqlTable(table)} WHERE instr(data,'data:image/')>0 LIMIT 1`,
        )
        .get()
    )
      throw new Error(`Inline image remains in ${table}`);
  }
  if (
    sql
      .prepare(
        "SELECT 1 FROM asset_references r LEFT JOIN asset_objects a ON a.id=r.asset_id WHERE a.id IS NULL LIMIT 1",
      )
      .get()
  )
    throw new Error("Dangling asset reference");
  for (const [table, refs] of Object.entries(REFERENCES))
    for (const [column, parent] of Object.entries(refs)) {
      if (
        sql
          .prepare(
            `SELECT 1 FROM ${sqlTable(table)} child LEFT JOIN ${sqlTable(parent)} parent ON parent.id=json_extract(child.data, '$.${column}') WHERE json_extract(child.data, '$.${column}') IS NOT NULL AND parent.id IS NULL LIMIT 1`,
          )
          .get()
      )
        throw new Error(`Missing reference: ${table}.${column}`);
    }
  for (const [table, keys] of Object.entries(UNIQUE_KEYS))
    for (const columns of keys) {
      if (
        sql
          .prepare(
            `SELECT 1 FROM ${sqlTable(table)} WHERE ${columns.map((c) => `${c} IS NOT NULL`).join(" AND ")} GROUP BY ${columns.join(",")} HAVING count(*)>1 LIMIT 1`,
          )
          .get()
      )
        throw new Error(`Duplicate key: ${table}/${columns.join(",")}`);
    }
  const codec = new CheckpointCodec(sql);
  const snapshots = sql.prepare("SELECT data FROM agent_checkpoints").all() as {
    data: string;
  }[];
  for (const row of snapshots) {
    const snapshot = JSON.parse(row.data).snapshot;
    for (const hash of [
      ...(snapshot.storage?.slice(0, 2) ?? []),
      ...Object.values(snapshot.writes).map((v) => (v as string[])[2]),
    ]) {
      const value = JSON.stringify(codec.decode(hash));
      if (value.includes("data:image/"))
        throw new Error("Inline image remains in checkpoint blobs");
    }
  }
  const media = sql.prepare("SELECT data FROM asset_objects").all() as {
    data: string;
  }[];
  let verifiedMedia = 0;
  for (const row of media) {
    const asset = JSON.parse(row.data);
    if (!asset.sha256) continue;
    const path = resolve(storageRoot, asset.bucket, asset.object_path);
    if (path === resolve(storageRoot) || !isWithinRoot(storageRoot, path))
      throw new Error("Invalid asset path");
    const digest = createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
    if (digest !== asset.sha256)
      throw new Error(`Media hash mismatch: ${asset.id}`);
    verifiedMedia++;
  }
  return {
    integrity: "ok",
    counts,
    checkpoints: snapshots.length,
    verifiedMedia,
  };
}
