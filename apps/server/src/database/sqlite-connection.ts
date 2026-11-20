import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { GROUPS } from "./tables.js";

const migrationRoots = new Set<string>();
const connections = new Map<string, Database.Database>();
export const TABLES = Object.values(GROUPS).flat();
const columns = [
  "id",
  "workspace_id",
  "project_id",
  "canvas_id",
  "session_id",
  "thread_id",
  "status",
  "job_type",
  "queue",
  "vt",
  "created_at",
  "updated_at",
  "completed_at",
  "deleted_at",
  "archived_at",
  "bucket",
  "object_path",
  "sha256",
  "namespace",
  "key",
  "msg_id",
  "reference_type",
  "reference_id",
  "asset_id",
  "slug",
  "skill_id",
  "file_path",
  "checkpoint_ns",
  "checkpoint_id",
];
export function sqlField(name: string) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name))
    throw new Error("Invalid database field");
  return columns.includes(name)
    ? `"${name}"`
    : `json_extract(data, '$.${name}')`;
}
export function sqlTable(name: string) {
  if (!TABLES.includes(name)) throw new Error(`Unknown table: ${name}`);
  return `"${name}"`;
}
export function getSqlite(root: string, migration = false): Database.Database {
  const location = resolve(root);
  if (migration) migrationRoots.add(location);
  const cached = connections.get(location);
  if (cached?.open) {
    if (
      !migrationRoots.has(location) &&
      cached
        .prepare("SELECT 1 FROM database_meta WHERE key='migration_incomplete'")
        .get()
    )
      throw new Error("Data maintenance in progress; stop API/Worker");
    return cached;
  }
  mkdirSync(location, { recursive: true, mode: 0o700 });
  const path = join(location, "loomic.db");
  // Never silently start an empty database over an existing JSON installation.
  if (
    !migration &&
    !existsSync(path) &&
    Object.keys(GROUPS).some((name) =>
      existsSync(join(location, `${name}.json`)),
    )
  )
    throw new Error(
      "Legacy JSON data requires migration. Stop API/Worker and run pnpm migrate:sqlite.",
    );
  const db = new Database(path, { timeout: 5000 });
  chmodSync(path, 0o600);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("synchronous = FULL");
  db.pragma("busy_timeout = 5000");
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY); CREATE TABLE IF NOT EXISTS database_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS file_commits(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS checkpoint_blobs(hash TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)))",
  );
  const version = db
    .prepare("SELECT max(version) AS version FROM schema_migrations")
    .get() as { version: number | null };
  if (version.version && version.version > 2) {
    db.close();
    throw new Error("Database schema is newer than this application");
  }
  if (!version.version)
    db.transaction(() => {
      for (const table of TABLES) {
        db.exec(
          `CREATE TABLE IF NOT EXISTS ${sqlTable(table)} (_key TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)), ${columns.map((c) => `"${c}" GENERATED ALWAYS AS (json_extract(data, '$.${c}')) VIRTUAL`).join(",")})`,
        );
      }
      for (const table of TABLES)
        db.exec(
          `CREATE INDEX IF NOT EXISTS idx_${table}_id ON ${sqlTable(table)}(id)`,
        );
      const indexes: Record<string, string[][]> = {
        agent_checkpoints: [["thread_id", "checkpoint_ns", "checkpoint_id"]],
        projects: [["workspace_id", "updated_at"]],
        canvases: [["project_id"]],
        chat_sessions: [["canvas_id", "updated_at"], ["thread_id"]],
        chat_messages: [["session_id", "created_at"]],
        agent_runs: [["session_id", "created_at"], ["thread_id"]],
        background_jobs: [
          ["session_id", "created_at"],
          ["status", "created_at"],
        ],
        queue_messages: [["queue", "vt", "msg_id"]],
        asset_objects: [["bucket", "object_path"], ["sha256"]],
        asset_references: [["asset_id"], ["reference_type", "reference_id"]],
        agent_store: [["namespace", "key"]],
        skill_files: [["skill_id"]],
        workspace_skills: [["workspace_id"]],
      };
      for (const [table, groups] of Object.entries(indexes))
        for (const keys of groups)
          db.exec(
            `CREATE INDEX IF NOT EXISTS idx_${table}_${keys.join("_")} ON ${sqlTable(table)}(${keys.map(sqlField).join(",")})`,
          );
      db.prepare("INSERT OR IGNORE INTO schema_migrations VALUES (1)").run();
    }).immediate();
  db.transaction(() => {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_background_jobs_canvas_node_job_recovery
      ON background_jobs(canvas_id, json_extract(data, '$.payload.node_id'), job_type, created_at DESC)`);
    db.prepare("INSERT OR IGNORE INTO schema_migrations VALUES (2)").run();
  }).immediate();
  const legacy = Object.keys(GROUPS).some((name) =>
    existsSync(join(location, `${name}.json`)),
  );
  if (
    !migration &&
    (db
      .prepare(
        "SELECT value FROM database_meta WHERE key='migration_incomplete'",
      )
      .get() ||
      (legacy &&
        !db
          .prepare("SELECT value FROM database_meta WHERE key='json_migrated'")
          .get()))
  ) {
    db.close();
    throw new Error(
      "Legacy JSON migration is required or incomplete; run pnpm migrate:sqlite while stopped",
    );
  }
  connections.set(location, db);
  return db;
}
export function closeSqlite(root?: string) {
  for (const [path, db] of connections)
    if (!root || path === resolve(root)) {
      if (db.open) db.close();
      connections.delete(path);
      migrationRoots.delete(path);
    }
}
export function recordKey(row: Record<string, unknown>) {
  if (row.id !== undefined) return String(row.id);
  if (row.msg_id !== undefined) return String(row.msg_id);
  if (row.namespace !== undefined && row.key !== undefined)
    return JSON.stringify([row.namespace, row.key]);
  if (row.workspace_id !== undefined) return String(row.workspace_id);
  return JSON.stringify(row);
}
