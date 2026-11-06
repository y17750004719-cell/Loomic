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
import { type FileDatabase, tableRows } from "../../database/file-store.js";
import {
  externalizeMedia,
  mediaWorkspace,
} from "../../features/uploads/inline-media.js";
import { convertImageReferences } from "../image-reference.js";
import { CheckpointCodec, collectCheckpointBlobs } from "./checkpoint-codec.js";

type Encoded = {
  storage?: [string, string, string | undefined];
  writes: Record<string, [string, string, string]>;
};
const keys = (config: RunnableConfig) => {
  const thread = String(config.configurable?.thread_id ?? "");
  if (!thread) throw new Error("Checkpoint thread_id is required");
  return [
    thread,
    String(config.configurable?.checkpoint_ns ?? ""),
    String(config.configurable?.checkpoint_id ?? ""),
  ] as const;
};

/** LangGraph owns serialization and pending-write rules; SQLite owns durability and deduplication. */
export class FileCheckpointer extends BaseCheckpointSaver {
  constructor(
    private db: FileDatabase,
    private baseUrl = "http://localhost:3001",
  ) {
    super();
  }

  private load(
    thread: string,
    ns: string,
    id: string,
    saver: MemorySaver,
    writesOnly = false,
  ) {
    const row = this.db.sqlite
      .prepare("SELECT data FROM agent_checkpoints WHERE _key=?")
      .get(JSON.stringify([thread, ns, id])) as { data: string } | undefined;
    if (!row) return;
    const encoded = JSON.parse(row.data).snapshot as Encoded;
    const codec = new CheckpointCodec(this.db.sqlite);
    const decode = (hash: string) =>
      Buffer.from(JSON.stringify(codec.decode(hash)));
    let needsParent = false;
    if (encoded.storage && !writesOnly) {
      const [checkpoint, metadata, parent] = encoded.storage;
      const checkpointValue = codec.decode(checkpoint) as { v: number };
      needsParent = checkpointValue.v < 4;
      const namespaces = saver.storage[thread] ?? {};
      saver.storage[thread] = namespaces;
      const checkpoints = namespaces[ns] ?? {};
      namespaces[ns] = checkpoints;
      checkpoints[id] = [
        Buffer.from(JSON.stringify(checkpointValue)),
        decode(metadata),
        parent ?? undefined,
      ];
    }
    saver.writes[JSON.stringify([thread, ns, id])] = Object.fromEntries(
      Object.entries(encoded.writes).map(([key, [task, channel, hash]]) => [
        key,
        [task, channel, decode(hash)],
      ]),
    );
    return needsParent ? encoded.storage?.[2] : undefined;
  }
  async getTuple(config: RunnableConfig) {
    await this.db.ready();
    const [thread, ns, requested] = keys(config);
    const id =
      requested ||
      (
        this.db.sqlite
          .prepare(
            "SELECT checkpoint_id FROM agent_checkpoints WHERE thread_id=? AND checkpoint_ns=? AND json_extract(data,'$.snapshot.storage') IS NOT NULL ORDER BY checkpoint_id DESC LIMIT 1",
          )
          .get(thread, ns) as { checkpoint_id: string } | undefined
      )?.checkpoint_id;
    if (!id) return undefined;
    const saver = new MemorySaver(this.serde);
    const parent = this.load(thread, ns, id, saver);
    if (parent) this.load(thread, ns, parent, saver, true);
    return saver.getTuple(
      requested
        ? config
        : {
            configurable: {
              thread_id: thread,
              checkpoint_ns: ns,
              checkpoint_id: id,
            },
          },
    );
  }
  async *list(config: RunnableConfig, options?: CheckpointListOptions) {
    await this.db.ready();
    const predicates: string[] = [
      "json_extract(data,'$.snapshot.storage') IS NOT NULL",
    ];
    const args: string[] = [];
    for (const [field, key] of [
      ["thread_id", "thread_id"],
      ["checkpoint_ns", "checkpoint_ns"],
      ["checkpoint_id", "checkpoint_id"],
    ]) {
      const value = config.configurable?.[key ?? ""];
      if (value !== undefined) {
        predicates.push(`${field}=?`);
        args.push(String(value));
      }
    }
    if (options?.before?.configurable?.checkpoint_id) {
      predicates.push("checkpoint_id<?");
      args.push(String(options.before.configurable.checkpoint_id));
    }
    const rows = this.db.sqlite
      .prepare(
        `SELECT thread_id,checkpoint_ns,checkpoint_id FROM agent_checkpoints WHERE ${predicates.join(" AND ")} ORDER BY thread_id,checkpoint_ns,checkpoint_id DESC`,
      )
      .all(...args) as {
      thread_id: string;
      checkpoint_ns: string;
      checkpoint_id: string;
    }[];
    let remaining = options?.limit ?? Number.POSITIVE_INFINITY;
    for (const row of rows) {
      if (remaining <= 0) return;
      const tuple = await this.getTuple({ configurable: row });
      if (
        !tuple ||
        (options?.filter &&
          !Object.entries(options.filter).every(
            ([key, value]) =>
              tuple.metadata?.[key as keyof CheckpointMetadata] === value,
          ))
      )
        continue;
      remaining--;
      yield tuple;
    }
  }
  private async access<T>(
    config: RunnableConfig,
    operation: (saver: MemorySaver) => Promise<T>,
    repairLegacyMime = false,
  ): Promise<T> {
    const [thread, ns, id] = keys(config);
    if (!id) throw new Error("Checkpoint checkpoint_id is required");
    return this.db.transaction(
      async (state) => {
        const saver = new MemorySaver(this.serde);
        this.load(thread, ns, id, saver);
        const result = await operation(saver);
        const assets = tableRows(state, "asset_objects");
        const workspace = mediaWorkspace(state);
        const codec = new CheckpointCodec(this.db.sqlite);
        const values: unknown[] = [];
        const encode = async (bytes: Uint8Array) => {
          const json = await externalizeMedia(
            JSON.parse(Buffer.from(bytes).toString()),
            this.db.storageRoot,
            assets,
            workspace,
            this.baseUrl,
            repairLegacyMime,
          );
          values.push(json);
          return this.db.sqlite.transaction(() => codec.encode(json))();
        };
        const stored = saver.storage[thread]?.[ns]?.[id];
        const snapshot: Encoded = { writes: {} };
        if (stored)
          snapshot.storage = [
            await encode(stored[0]),
            await encode(stored[1]),
            stored[2],
          ];
        for (const [key, [task, channel, value]] of Object.entries(
          saver.writes[JSON.stringify([thread, ns, id])] ?? {},
        ))
          snapshot.writes[key] = [task, channel, await encode(value)];
        const rowKey = JSON.stringify([thread, ns, id]);
        const row = {
          id: rowKey,
          thread_id: thread,
          checkpoint_ns: ns,
          checkpoint_id: id,
          snapshot,
        };
        const index = tableRows(state, "agent_checkpoints").findIndex(
          (r) => r.id === rowKey,
        );
        if (index >= 0) tableRows(state, "agent_checkpoints")[index] = row;
        else tableRows(state, "agent_checkpoints").push(row);
        const refId = `checkpoint:${rowKey}`;
        const ref = tableRows(state, "checkpoint_assets").find(
          (r) => r.id === refId,
        );
        const refs = { id: refId, thread_id: thread, values };
        if (ref) Object.assign(ref, refs);
        else tableRows(state, "checkpoint_assets").push(refs);
        return result;
      },
      [
        "agent_checkpoints",
        "checkpoint_assets",
        "asset_objects",
        "projects",
        "workspaces",
      ],
    );
  }
  put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
  ) {
    return this.access(
      {
        ...config,
        configurable: { ...config.configurable, checkpoint_id: checkpoint.id },
      },
      (saver) =>
        saver.put(
          config,
          {
            ...checkpoint,
            channel_values: compactValue(checkpoint.channel_values),
          },
          metadata,
        ),
    );
  }
  putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string) {
    return this.access(config, (saver) =>
      saver.putWrites(
        {
          ...config,
          configurable: {
            ...config.configurable,
            checkpoint_ns: config.configurable?.checkpoint_ns ?? "",
          },
        },
        writes.map(([channel, value]) => [channel, compactValue(value)]),
        taskId,
      ),
    );
  }
  async importSnapshot(
    saved: Pick<MemorySaver, "storage" | "writes">,
    repairLegacyMime = false,
  ) {
    const locations = new Map<string, [string, string, string]>();
    for (const [thread, namespaces] of Object.entries(saved.storage))
      for (const [ns, checkpoints] of Object.entries(namespaces))
        for (const id of Object.keys(checkpoints))
          locations.set(JSON.stringify([thread, ns, id]), [thread, ns, id]);
    for (const key of Object.keys(saved.writes)) {
      const [thread, ns, id] = JSON.parse(key);
      locations.set(JSON.stringify([thread, ns ?? "", id]), [
        thread,
        ns ?? "",
        id,
      ]);
    }
    for (const [key, [thread, ns, id]] of locations)
      await this.access(
        {
          configurable: {
            thread_id: thread,
            checkpoint_ns: ns,
            checkpoint_id: id,
          },
        },
        async (saver) => {
          const stored = saved.storage[thread]?.[ns]?.[id];
          if (stored) {
            const namespaces = saver.storage[thread] ?? {};
            saver.storage[thread] = namespaces;
            const checkpoints = namespaces[ns] ?? {};
            namespaces[ns] = checkpoints;
            checkpoints[id] = stored;
          }
          saver.writes[key] =
            saved.writes[key] ??
            saved.writes[JSON.stringify([thread, null, id])] ??
            {};
        },
        repairLegacyMime,
      );
  }
  async deleteThread(threadId: string) {
    await this.db.transaction(
      (state) => {
        state.agent_checkpoints = tableRows(state, "agent_checkpoints").filter(
          (r) => r.thread_id !== threadId,
        );
        state.checkpoint_assets = tableRows(state, "checkpoint_assets").filter(
          (r) => r.thread_id !== threadId,
        );
      },
      [
        "agent_checkpoints",
        "checkpoint_assets",
        "asset_objects",
        "projects",
        "workspaces",
      ],
    );
    await this.db.withWriteLock(() =>
      this.db.sqlite.transaction(() =>
        collectCheckpointBlobs(this.db.sqlite),
      )(),
    );
  }
}
function compactValue<T>(value: T): T {
  if (BaseMessage.isInstance(value))
    return convertImageReferences([value])[0] as T;
  if (Array.isArray(value)) return value.map(compactValue) as T;
  if (
    value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  )
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, compactValue(v)]),
    ) as T;
  return value;
}
