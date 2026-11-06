import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serialize } from "node:v8";
import { HumanMessage } from "@langchain/core/messages";
import { MemorySaver, emptyCheckpoint } from "@langchain/langgraph-checkpoint";
import sharp from "sharp";
import { afterEach, expect, it } from "vitest";
import { FileCheckpointer } from "../../agent/persistence/file-checkpointer.js";
import { restoreJobMedia } from "../../features/uploads/inline-media.js";
import { FileDatabase } from "../file-store.js";
import { closeSqlite } from "../sqlite-connection.js";
import {
  backupData,
  migrateFromJson,
  restoreData,
  verifySqlite,
} from "./migration.js";

const roots: string[] = [];
afterEach(async () => {
  closeSqlite();
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
    await rm(`${root}-backups`, { recursive: true, force: true });
  }
});
it("migrates all history, media, queue leases, usage and branched checkpoints without changing the source; reruns safely", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-migration-"));
  roots.push(root);
  const jpeg = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "blue" },
  })
    .jpeg()
    .toBuffer();
  const image = `data:image/png;base64,${jpeg.toString("base64")}`;
  const original = JSON.stringify({
    chat_messages: [
      {
        id: "m",
        session_id: "s",
        role: "user",
        content: "hello",
        content_blocks: [{ type: "image", assetId: "old", url: image }],
        created_at: "2025-01-01",
      },
    ],
    chat_sessions: [{ id: "s", canvas_id: "c", thread_id: "t" }],
    agent_runs: [
      {
        id: "run",
        session_id: "s",
        usage: { inputTokens: 42 },
        status: "completed",
      },
    ],
  });
  await writeFile(join(root, "chats.json"), original);
  await writeFile(
    join(root, "jobs.json"),
    JSON.stringify({
      background_jobs: [
        {
          id: "j",
          workspace_id: "w",
          status: "succeeded",
          payload: { prompt: "edit", input_images: [image] },
          attempt_count: 2,
        },
      ],
      queue_messages: [
        {
          msg_id: 7,
          queue: "image",
          vt: "2099-01-01T00:00:00.000Z",
          read_ct: 3,
          message: { job_id: "j" },
        },
      ],
    }),
  );
  await writeFile(
    join(root, "workspaces.json"),
    JSON.stringify({ workspaces: [{ id: "w" }] }),
  );
  await writeFile(
    join(root, "canvases.json"),
    JSON.stringify({ canvases: [{ id: "c", project_id: "p" }] }),
  );
  await writeFile(
    join(root, "projects.json"),
    JSON.stringify({ projects: [{ id: "p", workspace_id: "w" }] }),
  );
  const memory = new MemorySaver();
  const checkpoint = emptyCheckpoint();
  checkpoint.channel_values = {
    messages: [
      new HumanMessage({
        id: "one",
        content: [{ type: "image_url", image_url: image }],
      }),
    ],
  };
  const first = await memory.put(
    { configurable: { thread_id: "t", checkpoint_ns: "tools" } },
    checkpoint,
    { source: "input", step: 0, parents: {} },
  );
  await memory.putWrites(
    first,
    [["messages", [new HumanMessage("pending")]]],
    "task",
  );
  const next = emptyCheckpoint();
  next.channel_values = { messages: [new HumanMessage("branch")] };
  const second = await memory.put(first, next, {
    source: "loop",
    step: 1,
    parents: {},
  });
  const checkpointPath = join(
    root,
    "agent-threads",
    "thread",
    "ns",
    "checkpoint",
  );
  await mkdir(checkpointPath, { recursive: true });
  await writeFile(
    join(checkpointPath, "agent-checkpoints.json"),
    JSON.stringify({
      agent_checkpoints: [
        {
          snapshot: serialize({
            storage: memory.storage,
            writes: memory.writes,
          }).toString("base64"),
        },
      ],
    }),
  );
  expect(() => new FileDatabase(root).sqlite).toThrow(/migration/i);
  const result = await migrateFromJson(root, () => undefined);
  assert(result.backup);
  expect(result.alreadyMigrated).toBe(false);
  expect(
    await readFile(
      join(result.backup, "legacy-originals", "chats.json"),
      "utf8",
    ),
  ).toBe(original);
  const db = new FileDatabase(root);
  expect(db.rows("asset_objects")).toHaveLength(1);
  expect(db.rows("asset_objects")[0]).toMatchObject({
    mime_type: "image/jpeg",
    object_path: expect.stringMatching(/\.jpg$/),
  });
  const job = db.rows("background_jobs")[0];
  assert(job);
  expect(job).toMatchObject({
    status: "succeeded",
    attempt_count: 2,
    payload: { prompt: "edit" },
  });
  const payload = job.payload as { input_images: string[] };
  expect(payload.input_images[0]).not.toContain("base64");
  expect(
    await restoreJobMedia(payload.input_images, join(root, "storage"), (id) =>
      db.rows("asset_objects").find((a) => a.id === id),
    ),
  ).toEqual([`data:image/jpeg;base64,${jpeg.toString("base64")}`]);
  expect(db.rows("queue_messages")[0]).toMatchObject({
    msg_id: 7,
    read_ct: 3,
    vt: "2099-01-01T00:00:00.000Z",
  });
  expect(db.rows("agent_runs")[0]?.usage).toEqual({ inputTokens: 42 });
  const saver = new FileCheckpointer(db);
  const tuple = await saver.getTuple(first);
  expect(tuple?.pendingWrites?.[0]?.[0]).toBe("task");
  expect(tuple?.checkpoint.channel_values.messages).toHaveLength(1);
  expect((await saver.getTuple(second))?.parentConfig).toEqual(first);
  expect((await verifySqlite(root)).checkpoints).toBe(2);
  expect((await migrateFromJson(root, () => undefined)).alreadyMigrated).toBe(
    true,
  );
  const restored = join(root, "restore");
  await restoreData(restored, result.backup);
  roots.push(restored);
  expect(await readFile(join(restored, "chats.json"), "utf8")).toBe(original);
});
it("keeps failed migration blocked and preserves an immutable backup for repair and retry", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-migration-invalid-"));
  roots.push(root);
  await writeFile(join(root, "projects.json"), "broken");
  await expect(migrateFromJson(root, () => undefined)).rejects.toThrow();
  closeSqlite(root);
  expect(() => new FileDatabase(root).sqlite).toThrow(/incomplete/i);
  expect(await readFile(join(root, "projects.json"), "utf8")).toBe("broken");
});

it("rejects backups inside active data or media and excludes lock directories", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-backup-paths-"));
  roots.push(root);
  const storage = join(root, "storage");
  await mkdir(storage);
  await mkdir(join(root, ".database.lock"));
  await mkdir(join(root, ".migration.lock"));
  await writeFile(join(storage, "image.png"), "image");
  await expect(backupData(root, join(root, "backup"))).rejects.toThrow(
    /outside the active data/,
  );
  await expect(backupData(root, root)).rejects.toThrow(
    /outside the active data/,
  );
  await expect(backupData(root, join(storage, "backup"))).rejects.toThrow(
    /outside the active data/,
  );
  const target = await backupData(root);
  const manifest = JSON.parse(
    await readFile(join(target, "manifest.json"), "utf8"),
  );
  expect(manifest.externalStorage).toBe(false);
  expect(
    await readFile(join(target, "data", "storage", "image.png"), "utf8"),
  ).toBe("image");
  await expect(
    readFile(join(target, "data", ".database.lock")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  await expect(
    readFile(join(target, "data", ".migration.lock")),
  ).rejects.toMatchObject({ code: "ENOENT" });
});

it("leaves native SQLite installations untouched when there is no legacy history", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-native-"));
  roots.push(root);
  const db = new FileDatabase(root);
  await db.transaction(
    (state) => {
      state.profiles = [{ id: "native" }];
    },
    ["profiles"],
  );
  expect(await migrateFromJson(root, () => undefined)).toMatchObject({
    alreadyMigrated: true,
    backup: null,
  });
  closeSqlite(root);
  expect(new FileDatabase(root).rows("profiles")).toEqual([{ id: "native" }]);
});

it("backs up and restores SQLite with an external media directory, preserving the previous installation", async () => {
  const parent = await mkdtemp(join(tmpdir(), "loomic-external-"));
  roots.push(parent);
  const root = join(parent, "data");
  const storage = join(parent, "media");
  const target = join(parent, "backup");
  const db = new FileDatabase(root, storage);
  await db.transaction(
    (state) => {
      state.profiles = [{ id: "original" }];
    },
    ["profiles"],
  );
  await mkdir(storage);
  await writeFile(join(storage, "image.png"), "original media");
  closeSqlite(root);
  await backupData(root, target, storage);
  await new FileDatabase(root, storage).transaction(
    (state) => {
      state.profiles = [{ id: "new" }];
    },
    ["profiles"],
  );
  await writeFile(join(storage, "image.png"), "new media");
  const restored = await restoreData(root, target, storage);
  expect(new FileDatabase(root, storage).rows("profiles")).toEqual([
    { id: "original" },
  ]);
  expect(await readFile(join(storage, "image.png"), "utf8")).toBe(
    "original media",
  );
  assert(restored.preservedStorage);
  expect(
    await readFile(join(restored.preservedStorage, "image.png"), "utf8"),
  ).toBe("new media");
  expect(new FileDatabase(restored.preserved).rows("profiles")).toEqual([
    { id: "new" },
  ]);
  expect((await verifySqlite(root, undefined, storage)).integrity).toBe("ok");
});
