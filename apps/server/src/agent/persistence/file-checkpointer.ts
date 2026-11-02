import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { deserialize, serialize } from "node:v8";
import { BaseMessage } from "@langchain/core/messages";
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
import {
  REFERENCE_TABLES,
  synchronizeAssetReferences,
} from "../../features/uploads/asset-reference-service.js";
import { convertImageReferences } from "../image-reference.js";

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
    threadId?: string,
  ): Promise<T> {
    const access = () =>
      db.transaction(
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
          if (write)
            snapshotValues = checkpointStrings([saver.storage, saver.writes]);
          return write ? result : compactCheckpointValue(result);
        },
        ["agent_checkpoints"],
      );
    let snapshotValues: string[] = [];
    if (!write) return access();
    // Use the root deletion lock before checkpoint locks so purge cannot race a write.
    return this.db.transaction(async (state) => {
      const result = await access();
      const threads =
        threadId &&
        tableRows(state, "chat_sessions").some(
          (session) => session.thread_id === threadId,
        )
          ? [threadId]
          : [];
      for (const thread of threads) {
        const id = `thread:${thread}`;
        const previous = tableRows(state, "checkpoint_assets").find(
          (row) => row.id === id,
        );
        // shortcut: Only current snapshot assets are indexed; index older snapshots if they must retain media.
        const values = snapshotValues.filter(
          (value) =>
            value.includes("oss://") ||
            value.includes("/api/uploads/") ||
            value.includes("/api/local-files/") ||
            tableRows(state, "asset_objects").some(
              (asset) =>
                value.includes(String(asset.id)) ||
                value.includes(`${asset.bucket}/${asset.object_path}`),
            ),
        );
        if (previous) previous.values = values;
        else
          tableRows(state, "checkpoint_assets").push({
            id,
            thread_id: thread,
            values,
          });
      }
      synchronizeAssetReferences(state);
      return result;
    }, REFERENCE_TABLES);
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
    return this.access(
      this.location(config, checkpoint.id),
      true,
      (saver) =>
        saver.put(
          config,
          {
            ...checkpoint,
            channel_values: compactCheckpointValue(checkpoint.channel_values),
          },
          metadata,
        ),
      String(config.configurable?.thread_id ?? ""),
    );
  }
  putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string) {
    return this.access(
      this.location(config, String(config.configurable?.checkpoint_id ?? "")),
      true,
      (saver) =>
        saver.putWrites(
          config,
          writes.map(([channel, value]) => [
            channel,
            compactCheckpointValue(value),
          ]),
          taskId,
        ),
      String(config.configurable?.thread_id ?? ""),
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
        threadId,
      );
  }
}

function compactCheckpointValue<T>(value: T): T {
  if (BaseMessage.isInstance(value))
    return convertImageReferences([value])[0] as T;
  if (Array.isArray(value)) return value.map(compactCheckpointValue) as T;
  if (
    value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  )
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        compactCheckpointValue(entry),
      ]),
    ) as T;
  return value;
}

function checkpointStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value instanceof Uint8Array) {
    const decoded = Buffer.from(value).toString("utf8");
    try {
      return checkpointStrings(JSON.parse(decoded));
    } catch {
      return [decoded];
    }
  }
  if (Array.isArray(value)) return value.flatMap(checkpointStrings);
  if (value instanceof Map)
    return [...value.entries()].flatMap(checkpointStrings);
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(checkpointStrings);
  return [];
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
