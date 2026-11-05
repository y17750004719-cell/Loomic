import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { deserialize } from "node:v8";
import { MemorySaver } from "@langchain/langgraph-checkpoint";
import { FileCheckpointer } from "../src/agent/persistence/file-checkpointer.js";
import { loadServerEnv } from "../src/config/env.js";
import { FileDatabase as LegacyDatabase } from "../src/database/legacy-file-store.js";
import { createLocalClient } from "../src/database/repositories.js";
import { closeSqlite } from "../src/database/sqlite-connection.js";
import { createFileQueue } from "../src/queue/file-queue.js";

if (process.argv[2] === "--legacy") {
  const baselineRoot = process.argv[3] ?? "";
  const legacy = new LegacyDatabase(baselineRoot);
  const result: Record<string, unknown> = {
    legacy_chat: await measure(
      () =>
        legacy.transaction(
          (state) =>
            (state.chat_messages ?? []).filter(
              (row) => row.session_id === process.argv[4],
            ),
          ["chat_messages"],
        ),
      5,
    ),
  };
  const config = JSON.parse(process.argv[5] ?? "null");
  if (config)
    result.legacy_checkpoint_restore = await measure(async () => {
      const data = JSON.parse(
        await readFile(
          join(baselineRoot, "checkpoint", "agent-checkpoints.json"),
          "utf8",
        ),
      );
      const memory = new MemorySaver();
      const saved = deserialize(
        Buffer.from(data.agent_checkpoints[0].snapshot, "base64"),
      );
      memory.storage = saved.storage;
      memory.writes = saved.writes;
      await memory.getTuple({ configurable: config });
    }, 3);
  result.legacy_process_rss_bytes = process.memoryUsage().rss;
  console.log(JSON.stringify(result));
  process.exit(0);
}

const env = loadServerEnv();
const root = env.dataRoot;
const client = createLocalClient({
  dataRoot: root,
  localStorageRoot: env.localStorageRoot,
  port: env.port,
});
const db = client.database;
const migrated = db.sqlite
  .prepare("SELECT value FROM database_meta WHERE key='json_migrated'")
  .get() as { value: string } | undefined;
const backup = migrated ? JSON.parse(migrated.value).backup : undefined;

async function measure(run: () => Promise<unknown>, iterations = 50) {
  const times: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    await run();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return {
    iterations,
    p50_ms: times[Math.floor(times.length * 0.5)],
    p95_ms: times[Math.floor(times.length * 0.95)],
    max_ms: times.at(-1),
  };
}
const session = db.sqlite
  .prepare(
    "SELECT session_id FROM chat_messages GROUP BY session_id ORDER BY count(*) DESC LIMIT 1",
  )
  .get() as { session_id: string } | undefined;
const queue = createFileQueue(root);
const results: Record<string, unknown> = {
  sqlite_projects: await measure(async () => {
    const result = await client.from("projects").select("id,name");
    if (result.error) throw result.error;
  }),
  sqlite_empty_queue: await measure(
    () => queue.read("__benchmark_empty__", 30, 1),
    100,
  ),
  sqlite_concurrent_reads: await measure(() =>
    Promise.all(
      Array.from({ length: 10 }, () =>
        client
          .from("chat_messages")
          .select("id,content")
          .eq("session_id", session?.session_id ?? ""),
      ),
    ),
  ),
};
if (session) {
  results.sqlite_chat = await measure(async () => {
    const result = await client
      .from("chat_messages")
      .select("id,role,content,content_blocks,created_at")
      .eq("session_id", session.session_id);
    if (result.error) throw result.error;
  });
}
let thread:
  | { thread_id: string; checkpoint_ns: string; checkpoint_id: string }
  | undefined;
let largestBytes = 0;
if (backup)
  for (const row of db.sqlite
    .prepare(
      "SELECT thread_id,checkpoint_ns,checkpoint_id FROM agent_checkpoints",
    )
    .all() as {
    thread_id: string;
    checkpoint_ns: string;
    checkpoint_id: string;
  }[]) {
    const hash = (value: string) =>
      createHash("sha256").update(value).digest("hex");
    const path = join(
      backup,
      "data",
      "agent-threads",
      hash(row.thread_id),
      hash(row.checkpoint_ns),
      row.checkpoint_id,
      "agent-checkpoints.json",
    );
    const size = await stat(path)
      .then((s) => s.size)
      .catch(() => 0);
    if (size > largestBytes) {
      largestBytes = size;
      thread = row;
    }
  }
results.original_checkpoint_file_bytes = largestBytes;

if (thread)
  results.sqlite_checkpoint_restore = await measure(
    () => new FileCheckpointer(db).getTuple({ configurable: thread }),
    10,
  );
results.database_bytes = (await stat(join(root, "loomic.db"))).size;
results.sqlite_process_rss_bytes = process.memoryUsage().rss;
if (backup && session) {
  const temporary = await mkdtemp(join(tmpdir(), "loomic-sqlite-baseline-"));
  try {
    await cp(join(backup, "data", "chats.json"), join(temporary, "chats.json"));
    if (thread) {
      const hash = (value: string) =>
        createHash("sha256").update(value).digest("hex");
      const checkpointPath = join(
        backup,
        "data",
        "agent-threads",
        hash(thread.thread_id),
        hash(thread.checkpoint_ns),
        thread.checkpoint_id,
        "agent-checkpoints.json",
      );
      const { mkdir } = await import("node:fs/promises");
      await mkdir(join(temporary, "checkpoint"));
      await cp(
        checkpointPath,
        join(temporary, "checkpoint", "agent-checkpoints.json"),
      );
    }
    const baseline = await promisify(execFile)(
      process.execPath,
      [
        "--import",
        "tsx",
        process.argv[1] ?? "",
        "--legacy",
        temporary,
        session.session_id,
        JSON.stringify(thread ?? null),
      ],
      { maxBuffer: 1024 * 1024 },
    );
    Object.assign(results, JSON.parse(baseline.stdout));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
console.log(JSON.stringify(results, null, 2));
if (backup)
  await writeFile(
    join(backup, "benchmark-report.json"),
    JSON.stringify(results, null, 2),
  );
await queue.shutdown();
closeSqlite();
