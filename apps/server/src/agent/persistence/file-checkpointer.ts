import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { deserialize, serialize } from "node:v8";
import type { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseCheckpointSaver,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  MemorySaver,
  type PendingWrite,
} from "@langchain/langgraph-checkpoint";
import { tableRows } from "../../database/file-store.js";
import { FileDatabase } from "../../database/file-store.js";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** Delegate checkpoint serialization and pending-write semantics to LangGraph. */
export class FileCheckpointer extends BaseCheckpointSaver {
  constructor(private db: FileDatabase) {
    super();
  }

  private location(config: RunnableConfig, checkpointId: string): FileDatabase {
    const thread = String(config.configurable?.thread_id ?? "");
    if (!thread) throw new Error("Checkpoint thread_id is required");
    if (!/^[a-zA-Z0-9_-]{1,256}$/.test(checkpointId))
      throw new Error("Invalid checkpoint_id");
    return new FileDatabase(
      join(
        this.db.root,
        "agent-threads",
        hash(thread),
        hash(String(config.configurable?.checkpoint_ns ?? "")),
        checkpointId,
      ),
    );
  }

  private async access<T>(
    db: FileDatabase,
    write: boolean,
    operation: (saver: MemorySaver) => Promise<T>,
  ): Promise<T> {
    return db.transaction(
      async (state) => {
        const row = tableRows(state, "agent_checkpoints")[0];
        const saver = new MemorySaver(this.serde);
        if (row) {
          const saved = deserialize(
            Buffer.from(String(row.snapshot), "base64"),
          ) as Pick<MemorySaver, "storage" | "writes">;
          saver.storage = saved.storage;
          saver.writes = saved.writes;
        }
        const result = await operation(saver);
        if (write)
          state.agent_checkpoints = [
            {
              snapshot: serialize({
                storage: saver.storage,
                writes: saver.writes,
              }).toString("base64"),
            },
          ];
        return result;
      },
      ["agent_checkpoints"],
    );
  }

  async getTuple(config: RunnableConfig) {
    const id = config.configurable?.checkpoint_id as string | undefined;
    if (id)
      return this.access(this.location(config, id), false, (saver) =>
        saver.getTuple(config),
      );
    const namespace = join(this.location(config, "placeholder").root, "..");
    const ids = await directories(namespace);
    for (const checkpointId of ids.sort().reverse()) {
      const tuple = await this.access(
        this.location(config, checkpointId),
        false,
        (saver) => saver.getTuple(config),
      );
      if (tuple) return tuple;
    }
    return undefined;
  }
  async *list(config: RunnableConfig, options?: CheckpointListOptions) {
    const root = join(this.db.root, "agent-threads");
    let remaining = options?.limit ?? Number.POSITIVE_INFINITY;
    const threadId = config.configurable?.thread_id;
    const ns = config.configurable?.checkpoint_ns;
    for (const thread of threadId
      ? [hash(String(threadId))]
      : await directories(root)) {
      for (const namespace of ns !== undefined
        ? [hash(String(ns))]
        : await directories(join(root, thread))) {
        const folder = join(root, thread, namespace);
        for (const id of (await directories(folder)).sort().reverse()) {
          if (remaining <= 0) return;
          const tuples = await this.access(
            new FileDatabase(join(folder, id)),
            false,
            async (saver) => {
              const rows = [];
              for await (const tuple of saver.list(config, options))
                rows.push(tuple);
              return rows;
            },
          );
          for (const tuple of tuples) {
            remaining--;
            yield tuple;
          }
        }
      }
    }
  }
  put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
  ) {
    return this.access(this.location(config, checkpoint.id), true, (saver) =>
      saver.put(config, checkpoint, metadata),
    );
  }
  putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string) {
    return this.access(
      this.location(config, String(config.configurable?.checkpoint_id ?? "")),
      true,
      (saver) => saver.putWrites(config, writes, taskId),
    );
  }
  async deleteThread(threadId: string) {
    const configs = [];
    for await (const tuple of this.list({
      configurable: { thread_id: threadId },
    }))
      configs.push(tuple.config);
    for (const config of configs)
      await this.access(
        this.location(config, String(config.configurable?.checkpoint_id)),
        true,
        (saver) => saver.deleteThread(threadId),
      );
  }
}

async function directories(path: string): Promise<string[]> {
  try {
    return (await readdir(path, { withFileTypes: true }))
      .filter(
        (entry) => entry.isDirectory() && /^[a-zA-Z0-9_-]+$/.test(entry.name),
      )
      .map((entry) => entry.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
