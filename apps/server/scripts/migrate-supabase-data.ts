import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { serialize } from "node:v8";
import { MemorySaver } from "@langchain/langgraph-checkpoint";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import pg from "pg";
import { FileCheckpointer } from "../src/agent/persistence/file-checkpointer.js";
import { loadServerEnv } from "../src/config/env.js";
import type { FileState } from "../src/database/file-store.js";
import { closeSqlite } from "../src/database/sqlite-connection.js";
import { createMediaDatabase } from "../src/features/uploads/media-persistence-service.js";
import { migrateLocalStorage } from "../src/features/uploads/migrate-local-storage.js";
import {
  readLocalAsset,
  writeLocalAsset,
} from "../src/features/uploads/upload-service.js";
import { createLegacyStorage } from "./legacy-storage.js";

// This command never changes the source database, source files or existing destination records.
const env = loadServerEnv();
const db = createMediaDatabase(env);
const pool = new pg.Pool({
  connectionString: process.env.SUPABASE_DB_URL,
  max: 2,
  connectionTimeoutMillis: 5000,
});

async function migrate() {
  if (
    !process.env.SUPABASE_DB_URL ||
    !process.env.SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  )
    throw new Error(
      "Legacy source credentials are required only for this migration",
    );
  await db.transaction((state) => {
    if (Object.values(state).some((rows) => rows.length))
      throw new Error(
        "Destination already contains data; use an empty LOOMIC_DATA_ROOT for migration",
      );
  });
  const snapshot: FileState = {};
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const tables = [
      "profiles",
      "workspaces",
      "workspace_settings",
      "projects",
      "canvases",
      "chat_sessions",
      "chat_messages",
      "agent_runs",
      "background_jobs",
      "asset_objects",
      "assets",
      "skills",
      "skill_files",
      "workspace_skills",
    ];
    for (const table of tables) {
      const result = await connection.query(`SELECT * FROM public.${table}`);
      snapshot[table] = JSON.parse(JSON.stringify(result.rows));
    }
    snapshot.queue_messages = [];
    for (const queue of ["image_generation_jobs", "video_generation_jobs"]) {
      const result = await connection.query(
        `SELECT msg_id, read_ct, enqueued_at, vt, message FROM pgmq.q_${queue}`,
      );
      snapshot.queue_messages.push(
        ...JSON.parse(JSON.stringify(result.rows)).map(
          (row: Record<string, unknown>) => ({ ...row, queue }),
        ),
      );
    }
    const items = await connection.query(
      "SELECT namespace_path, key, value, created_at, updated_at FROM langgraph.store WHERE expires_at IS NULL OR expires_at > now()",
    );
    snapshot.agent_store = items.rows.map((row) => ({
      namespace: row.namespace_path.split(":"),
      key: row.key,
      value: row.value,
      created_at: row.created_at.toISOString(),
      updated_at: row.updated_at.toISOString(),
    }));
    await connection.query("COMMIT");
  } finally {
    connection.release();
  }

  const memory = new MemorySaver();
  const source = new PostgresSaver(pool, undefined, { schema: "langgraph" });
  let checkpointCount = 0;
  for await (const tuple of source.list({})) {
    const config = tuple.parentConfig ?? {
      configurable: {
        thread_id: tuple.config.configurable?.thread_id,
        checkpoint_ns: tuple.config.configurable?.checkpoint_ns ?? "",
      },
    };
    assert(tuple.metadata, "Source checkpoint metadata missing");
    await memory.put(config, tuple.checkpoint, tuple.metadata);
    const tasks = new Map<string, Array<[string, unknown]>>();
    for (const [task, channel, value] of tuple.pendingWrites ?? []) {
      const writes = tasks.get(task) ?? [];
      writes.push([channel, value]);
      tasks.set(task, writes);
    }
    for (const [task, writes] of tasks)
      await memory.putWrites(tuple.config, writes, task);
    checkpointCount++;
  }
  snapshot.agent_checkpoints = [
    {
      snapshot: serialize({
        storage: memory.storage,
        writes: memory.writes,
      }).toString("base64"),
    },
  ];
  const backup = join(
    env.dataRoot,
    "backups",
    `supabase-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  );
  await mkdir(backup, { recursive: true, mode: 0o700 });
  await writeFile(
    join(backup, "snapshot.json"),
    JSON.stringify(snapshot, null, 2),
    { mode: 0o600, flag: "wx" },
  );
  console.log(
    JSON.stringify({
      phase: "snapshot",
      checkpoints: checkpointCount,
      tables: Object.fromEntries(
        Object.entries(snapshot).map(([key, rows]) => [key, rows.length]),
      ),
    }),
  );

  const legacyRoot =
    process.env.LOOMIC_STORAGE_ROOT?.replace(/^~\//, `${homedir()}/`) ??
    join(homedir(), ".loomic", "storage");
  async function copyFolder(prefix = "") {
    const entries = await readdir(join(legacyRoot, prefix), {
      withFileTypes: true,
    }).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const entry of entries) {
      if (entry.name === ".DS_Store") continue;
      const path = join(prefix, entry.name);
      if (entry.isDirectory()) await copyFolder(path);
      else if (entry.isFile()) {
        const slash = path.indexOf("/");
        const bucket = path.slice(0, slash);
        const objectPath = path.slice(slash + 1);
        if (slash < 1) throw new Error("Unexpected legacy storage layout");
        const contents = await readFile(join(legacyRoot, path));
        const existing = await readLocalAsset(
          env.localStorageRoot,
          bucket,
          objectPath,
        ).catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (existing && !existing.equals(contents))
          throw new Error("Local media conflict; no files overwritten");
        if (!existing)
          await writeLocalAsset(
            env.localStorageRoot,
            bucket,
            objectPath,
            contents,
          );
      }
    }
  }
  await copyFolder();
  const media = await migrateLocalStorage(
    createLegacyStorage(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
    ),
    env.localStorageRoot,
  );
  snapshot.agent_checkpoints = [];
  await db.transaction((state) => {
    if (Object.values(state).some((rows) => rows.length))
      throw new Error(
        "Destination changed during migration; data preserved in backup",
      );
    Object.assign(state, snapshot);
  });
  const localCheckpointer = new FileCheckpointer(
    db,
    `http://localhost:${env.port}`,
  );
  for await (const tuple of memory.list({})) {
    const config = tuple.parentConfig ?? {
      configurable: {
        thread_id: tuple.config.configurable?.thread_id,
        checkpoint_ns: tuple.config.configurable?.checkpoint_ns ?? "",
      },
    };
    assert(tuple.metadata, "Checkpoint metadata missing");
    await localCheckpointer.put(config, tuple.checkpoint, tuple.metadata);
    const tasks = new Map<string, Array<[string, unknown]>>();
    for (const [task, channel, value] of tuple.pendingWrites ?? []) {
      const writes = tasks.get(task) ?? [];
      writes.push([channel, value]);
      tasks.set(task, writes);
    }
    for (const [task, writes] of tasks)
      await localCheckpointer.putWrites(tuple.config, writes, task);
  }
  assert.equal(db.rows("agent_checkpoints").length, checkpointCount);
  console.log(
    JSON.stringify({
      status: "complete",
      checkpoints: checkpointCount,
      media,
      backup,
    }),
  );
}

try {
  await migrate();
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : "Migration failed; source data is unchanged",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
  closeSqlite(env.dataRoot);
}
