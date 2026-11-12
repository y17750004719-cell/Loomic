import assert from "node:assert/strict";
import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { collectCheckpointBlobs } from "../../agent/persistence/checkpoint-codec.js";
import { FileDatabase, tableRows } from "../file-store.js";
import { backupData } from "./migration.js";

const PROJECT_TABLES = [
  "projects",
  "canvases",
  "chat_sessions",
  "chat_messages",
  "agent_runs",
  "assets",
  "asset_objects",
  "asset_references",
  "checkpoint_assets",
  "agent_checkpoints",
];

async function checkTree(path: string): Promise<void> {
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (!info) return;
  if (info.isSymbolicLink()) throw new Error(`Refusing symbolic link: ${path}`);
  if (info.isDirectory())
    for (const entry of await readdir(path)) await checkTree(join(path, entry));
}

/** Offline reset only; the maintenance CLI checks services and holds its lock. */
export async function clearProjectData(root: string, storageRoot: string) {
  const directories = [
    ...["project-assets", "chat-attachments"].map((name) =>
      join(storageRoot, name),
    ),
    ...["projects", "sandbox", "sandbox-dev", "agent-threads", "trash"].map(
      (name) => join(root, name),
    ),
  ];
  await checkTree(storageRoot);
  for (const path of directories) await checkTree(path);
  const db = new FileDatabase(root, storageRoot);
  await db.ready();
  assert.equal(db.sqlite.pragma("integrity_check", { simple: true }), "ok");
  db.sqlite.pragma("wal_checkpoint(TRUNCATE)");
  const backup = await backupData(root, undefined, storageRoot);
  const counts = await db.transaction((state) => {
    const threads = new Set(
      tableRows(state, "chat_sessions").map((row) => row.thread_id),
    );
    const jobs = tableRows(state, "background_jobs").filter(
      (row) => row.project_id || row.canvas_id || row.session_id,
    );
    const jobIds = new Set(jobs.map((row) => row.id));
    const removed: Record<string, number> = {};
    for (const table of PROJECT_TABLES) {
      removed[table] = tableRows(state, table).length;
      state[table] = [];
    }
    state.background_jobs = tableRows(state, "background_jobs").filter(
      (row) => !jobIds.has(row.id),
    );
    state.queue_messages = tableRows(state, "queue_messages").filter(
      (row) =>
        !jobIds.has(
          (row.message as Record<string, unknown> | undefined)?.job_id,
        ),
    );
    state.agent_store = tableRows(state, "agent_store").filter(
      (row) =>
        !Array.isArray(row.namespace) ||
        (row.namespace[0] !== "projects" &&
          !row.namespace.some((part) => threads.has(part))),
    );
    removed.background_jobs = jobs.length;
    return removed;
  });
  await db.withWriteLock(() =>
    db.sqlite.transaction(() => collectCheckpointBlobs(db.sqlite))(),
  );
  for (const path of directories)
    await rm(path, { recursive: true, force: true });
  assert.equal(db.sqlite.pragma("integrity_check", { simple: true }), "ok");
  return { backup, removed: counts };
}
