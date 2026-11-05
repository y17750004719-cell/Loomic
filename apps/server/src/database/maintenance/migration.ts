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
import { join, resolve } from "node:path";
import { deserialize } from "node:v8";
import type { MemorySaver } from "@langchain/langgraph-checkpoint";
import { CheckpointCodec } from "../../agent/persistence/checkpoint-codec.js";
import { FileCheckpointer } from "../../agent/persistence/file-checkpointer.js";
import {
  REFERENCE_TABLES,
  synchronizeAssetReferences,
} from "../../features/uploads/asset-reference-service.js";
import {
  externalizeMedia,
  mediaWorkspace,
} from "../../features/uploads/inline-media.js";
import { MediaPersistenceService } from "../../features/uploads/media-persistence-service.js";
import {
  FileDatabase,
  type FileState,
  type RecordData,
  tableRows,
} from "../file-store.js";
import { FileDatabase as LegacyDatabase } from "../legacy-file-store.js";
import { REFERENCES, UNIQUE_KEYS } from "../records.js";
import {
  closeSqlite,
  getSqlite,
  recordKey,
  sqlTable,
} from "../sqlite-connection.js";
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
  if (
    resolve(target) === resolve(root) ||
    resolve(target).startsWith(`${resolve(root)}/`)
  )
    throw new Error("Backup must be outside the active data directory");
  if (
    resolve(target) === resolve(storageRoot) ||
    resolve(target).startsWith(`${resolve(storageRoot)}/`)
  )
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
      ![".database.lock", ".migration.lock"].includes(
        path.split("/").at(-1) ?? "",
      ),
  });
  const externalStorage =
    !resolve(storageRoot).startsWith(`${resolve(root)}/`) &&
    resolve(storageRoot) !== resolve(root);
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
  if (resolve(backup).startsWith(`${resolve(root)}/`))
    throw new Error("Restore backup must be outside the active data directory");
  closeSqlite(root);
  let preservedStorage: string | undefined;
  if (manifest.externalStorage) {
    if (
      resolve(storageRoot) === resolve(root) ||
      resolve(storageRoot).startsWith(`${resolve(root)}/`)
    )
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
async function* checkpointFiles(root: string): AsyncGenerator<string> {
  if (!(await exists(root))) return;
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isSymbolicLink())
      throw new Error(`Refusing symbolic link in checkpoint tree: ${path}`);
    if (entry.isDirectory()) yield* checkpointFiles(path);
    else if (entry.name === "agent-checkpoints.json") yield path;
  }
}
function groupedRows(contents: unknown, group: string): FileState {
  if (!contents || typeof contents !== "object" || Array.isArray(contents))
    throw new Error(`Invalid legacy ${group}.json`);
  const state: FileState = {};
  for (const table of GROUPS[group] ?? []) {
    const rows = (contents as FileState)[table] ?? [];
    if (
      !Array.isArray(rows) ||
      rows.some((r) => !r || typeof r !== "object" || Array.isArray(r))
    )
      throw new Error(`Invalid legacy table ${table}`);
    state[table] = rows;
  }
  return state;
}

export async function migrateFromJson(
  root: string,
  onProgress = (message: string) => console.log(message),
  storageRoot = join(root, "storage"),
  baseUrl = "http://localhost:3001",
) {
  const sql = getSqlite(root, true);
  const completed = sql
    .prepare("SELECT value FROM database_meta WHERE key='json_migrated'")
    .get() as { value: string } | undefined;
  if (completed) {
    const report = JSON.parse(completed.value);
    await archiveLegacy(root, report.backup);
    return { alreadyMigrated: true, ...report };
  }
  const previous = sql
    .prepare("SELECT value FROM database_meta WHERE key='migration_incomplete'")
    .get() as { value: string } | undefined;
  if (
    !previous &&
    !(
      await Promise.all(
        [
          ...Object.keys(GROUPS).map((name) => join(root, `${name}.json`)),
          join(root, "agent-threads"),
        ].map(exists),
      )
    ).some(Boolean)
  ) {
    const report = await verifySqlite(root, undefined, storageRoot);
    return {
      alreadyMigrated: true,
      backup: null,
      counts: report.counts,
      checkpointFiles: report.checkpoints,
    };
  }
  // Publish a durable maintenance marker before copying; new code refuses all writers.
  sql
    .prepare(
      "INSERT OR IGNORE INTO database_meta VALUES ('migration_incomplete',?)",
    )
    .run(JSON.stringify({ started_at: new Date().toISOString() }));
  sql.pragma("wal_checkpoint(TRUNCATE)");
  let backup = previous
    ? (JSON.parse(previous.value).backup as string | undefined)
    : undefined;
  if (!backup) {
    backup = await backupData(root, undefined, storageRoot);
    sql
      .prepare(
        "UPDATE database_meta SET value=? WHERE key='migration_incomplete'",
      )
      .run(JSON.stringify({ backup }));
  }
  onProgress(`Backup preserved: ${backup}`);
  // Recover an old multi-file journal only in a working copy, leaving the backup immutable.
  let source = join(backup, "data");
  if (await exists(join(source, ".transaction.json"))) {
    const recovered = join(backup, "recovered-json");
    if (!(await exists(recovered))) {
      await mkdir(recovered);
      for (const name of [...Object.keys(GROUPS), ".transaction"])
        if (await exists(join(source, `${name}.json`)))
          await cp(
            join(source, `${name}.json`),
            join(recovered, `${name}.json`),
          );
      await new LegacyDatabase(recovered).transaction(() => undefined);
    }
    source = recovered;
  }
  const media = new MediaPersistenceService(baseUrl);
  const db = new FileDatabase(root, storageRoot, (context) =>
    media.prepare(context),
  );
  const state: FileState = {};
  for (const [group, tables] of Object.entries(GROUPS)) {
    if (group === "agent-checkpoints") continue;
    const file = join(source, `${group}.json`);
    Object.assign(
      state,
      (await exists(file))
        ? groupedRows(JSON.parse(await readFile(file, "utf8")), group)
        : Object.fromEntries(tables.map((t) => [t, []])),
    );
  }
  const systemAssets = tableRows(state, "asset_objects").filter(
    (asset) => String(asset.object_path).split("/").at(-1) === ".DS_Store",
  );
  if (
    systemAssets.some((asset) =>
      tableRows(state, "asset_references").some(
        (ref) => ref.asset_id === asset.id,
      ),
    )
  )
    throw new Error("System file unexpectedly has media references");
  state.asset_objects = tableRows(state, "asset_objects").filter(
    (asset) => !systemAssets.includes(asset),
  );
  for (const asset of systemAssets)
    sql.prepare("DELETE FROM asset_objects WHERE _key=?").run(recordKey(asset));
  const assets = tableRows(state, "asset_objects");
  for (const asset of assets) {
    const path = resolve(
      storageRoot,
      String(asset.bucket),
      String(asset.object_path),
    );
    if (!path.startsWith(`${resolve(storageRoot)}/`))
      throw new Error("Invalid legacy asset path");
    if (await exists(path))
      asset.sha256 = createHash("sha256")
        .update(await readFile(path))
        .digest("hex");
  }
  const counts: Record<string, number> = {};
  const put = (table: string, rows: RecordData[]) => {
    const statement = sql.prepare(
      `INSERT INTO ${sqlTable(table)}(_key,data) VALUES (?,?) ON CONFLICT(_key) DO UPDATE SET data=excluded.data`,
    );
    sql.transaction(() => {
      for (const row of rows)
        statement.run(recordKey(row), JSON.stringify(row));
    })();
  };
  for (const [table, rows] of Object.entries(state)) {
    counts[table] = rows.length;
    if (table === "asset_objects") continue;
    for (let index = 0; index < rows.length; index++)
      rows[index] = await externalizeMedia(
        rows[index] ?? {},
        storageRoot,
        assets,
        mediaWorkspace(state, rows[index]),
        baseUrl,
      );
    put(table, rows);
    onProgress(`${table}: ${rows.length} records`);
  }
  put("asset_objects", assets);
  await db.transaction((s) => synchronizeAssetReferences(s), REFERENCE_TABLES);
  const saver = new FileCheckpointer(db, baseUrl);
  let checkpoints = 0;
  const importFile = async (file: string) => {
    const importKey = `checkpoint_import:${file}`;
    if (sql.prepare("SELECT 1 FROM database_meta WHERE key=?").get(importKey)) {
      checkpoints++;
      return;
    }
    const group = groupedRows(
      JSON.parse(await readFile(file, "utf8")),
      "agent-checkpoints",
    );
    for (const row of group.agent_checkpoints ?? []) {
      if (typeof row.snapshot !== "string")
        throw new Error(`Invalid legacy checkpoint snapshot: ${file}`);
      const memory = deserialize(Buffer.from(row.snapshot, "base64")) as Pick<
        MemorySaver,
        "storage" | "writes"
      >;
      if (!memory.storage || !memory.writes)
        throw new Error(`Invalid checkpoint payload: ${file}`);
      await saver.importSnapshot(memory);
    }
    sql
      .prepare("INSERT OR REPLACE INTO database_meta VALUES (?,?)")
      .run(importKey, "complete");
    checkpoints++;
    if (checkpoints % 10 === 0)
      onProgress(`Checkpoints imported: ${checkpoints}`);
  };
  if (await exists(join(source, "agent-checkpoints.json")))
    await importFile(join(source, "agent-checkpoints.json"));
  for await (const file of checkpointFiles(
    join(backup, "data", "agent-threads"),
  ))
    await importFile(file);
  // Compare every business record, including message order fields and usage, before activation.
  for (const [table, rows] of Object.entries(state)) {
    if (
      ["asset_objects", "asset_references", "checkpoint_assets"].includes(table)
    )
      continue;
    const get = sql.prepare(`SELECT data FROM ${sqlTable(table)} WHERE _key=?`);
    for (const row of rows) {
      const stored = get.get(recordKey(row)) as { data: string } | undefined;
      if (stored?.data !== JSON.stringify(row))
        throw new Error(`Migrated record differs: ${table}/${recordKey(row)}`);
    }
  }
  const report = {
    backup,
    counts,
    checkpointFiles: checkpoints,
    completed_at: new Date().toISOString(),
  };
  await verifySqlite(root, counts, storageRoot);
  sql.transaction(() => {
    sql
      .prepare("INSERT INTO database_meta VALUES ('json_migrated',?)")
      .run(JSON.stringify(report));
    sql
      .prepare("DELETE FROM database_meta WHERE key='migration_incomplete'")
      .run();
  })();
  sql.pragma("wal_checkpoint(TRUNCATE)");
  await writeFile(
    join(backup, "migration-report.json"),
    JSON.stringify(report, null, 2),
    { mode: 0o600 },
  );
  await archiveLegacy(root, backup);
  return { alreadyMigrated: false, ...report };
}

export async function verifySqlite(
  root: string,
  expected?: Record<string, number>,
  storageRoot = join(root, "storage"),
) {
  const sql = getSqlite(root, true);
  if (
    !expected &&
    sql
      .prepare("SELECT 1 FROM database_meta WHERE key='migration_incomplete'")
      .get()
  )
    throw new Error(
      "Migration incomplete; verification is not an activation step",
    );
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
      expected?.[table] !== undefined &&
      !["asset_objects", "asset_references", "checkpoint_assets"].includes(
        table,
      ) &&
      counts[table] !== expected[table]
    )
      throw new Error(`Record count mismatch: ${table}`);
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
    if (!path.startsWith(`${resolve(storageRoot)}/`))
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

async function archiveLegacy(root: string, backup: string) {
  const archive = join(backup, "legacy-originals");
  await mkdir(archive, { recursive: true, mode: 0o700 });
  for (const name of [
    ...Object.keys(GROUPS).map((name) => `${name}.json`),
    ".transaction.json",
    "agent-threads",
  ]) {
    if (!(await exists(join(root, name)))) continue;
    if (await exists(join(archive, name)))
      throw new Error(`Legacy archive already exists: ${name}`);
    await rename(join(root, name), join(archive, name));
  }
}
