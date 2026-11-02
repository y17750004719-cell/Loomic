import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { emptyCheckpoint } from "@langchain/langgraph-checkpoint";
import { afterEach, describe, expect, it } from "vitest";
import { FileDatabase, tableRows } from "../../database/file-store.js";
import { createAgentPersistenceService } from "./index.js";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});
async function fixture() {
  const dataRoot = await mkdtemp(join(tmpdir(), "loomic-persistence-"));
  roots.push(dataRoot);
  const service = createAgentPersistenceService({ dataRoot });
  const persistence = await service.getPersistence();
  if (!persistence) throw new Error("Persistence unavailable");
  return { dataRoot, service, ...persistence };
}

describe("file agent persistence", () => {
  it("checkpoints and restores image references with over 60% less serialized data, including pending writes", async () => {
    const { dataRoot, checkpointer } = await fixture();
    const config = { configurable: { thread_id: "image-thread" } };
    const message = new HumanMessage({
      id: "attachment-message",
      content: [
        {
          type: "text",
          text: '<input_images><image index="1" asset_id="asset-a" /></input_images>',
        },
        {
          type: "image_url",
          image_url: `data:image/png;base64,${"a".repeat(200000)}`,
        },
      ],
    });
    const checkpoint = emptyCheckpoint();
    checkpoint.channel_values = { messages: [message] };
    const saved = await checkpointer.put(
      config,
      checkpoint,
      { source: "input", step: -1, parents: {} },
      {},
    );
    await checkpointer.putWrites(
      saved,
      [["messages", [message]]],
      "task-image",
    );
    const restarted = await createAgentPersistenceService({
      dataRoot,
    }).getPersistence();
    const tuple = await restarted?.checkpointer.getTuple(saved);
    const restored = (
      tuple?.checkpoint.channel_values.messages as HumanMessage[]
    )[0];
    expect(restored).toBeInstanceOf(HumanMessage);
    expect(restored?.id).toBe("attachment-message");
    expect(JSON.stringify(tuple)).not.toContain("base64");
    expect(JSON.stringify(tuple)).toContain("[Image: asset-a]");
    expect(JSON.stringify(tuple).length).toBeLessThan(
      JSON.stringify(message).length * 0.4,
    );
    expect(JSON.stringify(message)).toContain("base64");
    expect(tuple?.pendingWrites).toHaveLength(1);
  });
  it("reuses the local persistence without database credentials", async () => {
    const { service } = await fixture();
    expect(await service.getPersistence()).toBe(await service.getPersistence());
  });
  it("restores checkpoint messages, parent links and pending writes after restart", async () => {
    const { dataRoot, checkpointer } = await fixture();
    const config = {
      configurable: { thread_id: "thread-a", checkpoint_ns: "" },
    };
    const checkpoint = emptyCheckpoint();
    checkpoint.channel_values = {
      messages: [new AIMessage("persisted reply")],
    };
    const saved = await checkpointer.put(
      config,
      checkpoint,
      { source: "input", step: -1, parents: {} },
      {},
    );
    await checkpointer.putWrites(saved, [["output", "pending"]], "task-1");
    const second = emptyCheckpoint();
    const next = await checkpointer.put(
      saved,
      second,
      { source: "loop", step: 0, parents: {} },
      {},
    );
    const restarted = await createAgentPersistenceService({
      dataRoot,
    }).getPersistence();
    assert(restarted);
    const tuple = await restarted.checkpointer.getTuple(saved);
    expect(tuple?.checkpoint.channel_values.messages).toEqual([
      expect.objectContaining({ content: "persisted reply" }),
    ]);
    expect(tuple?.pendingWrites).toContainEqual([
      "task-1",
      "output",
      "pending",
    ]);
    expect((await restarted.checkpointer.getTuple(config))?.config).toEqual(
      next,
    );
    expect((await restarted.checkpointer.getTuple(next))?.parentConfig).toEqual(
      saved,
    );
    const history = [];
    for await (const item of restarted.checkpointer.list(config))
      history.push(item);
    expect(history).toHaveLength(2);
    await restarted.checkpointer.deleteThread("thread-a");
    expect(await restarted.checkpointer.getTuple(config)).toBeUndefined();
  });
  it("preserves store values, namespaces and timestamps across instances", async () => {
    const { dataRoot, store } = await fixture();
    await store.put(["projects", "one"], "prefs", { theme: "dark" });
    const before = await store.get(["projects", "one"], "prefs");
    const persistence = await createAgentPersistenceService({
      dataRoot,
    }).getPersistence();
    assert(persistence);
    const restarted = persistence.store;
    expect(await restarted.get(["projects", "one"], "prefs")).toEqual(before);
    expect(
      await restarted.search(["projects"], { filter: { theme: "dark" } }),
    ).toHaveLength(1);
    expect(await restarted.listNamespaces({ prefix: ["projects"] })).toEqual([
      ["projects", "one"],
    ]);
    await restarted.delete(["projects", "one"], "prefs");
    expect(await store.get(["projects", "one"], "prefs")).toBeNull();
  });

  it("replaces indexed references with the current snapshot instead of accumulating history", async () => {
    const { dataRoot, checkpointer } = await fixture();
    const db = new FileDatabase(dataRoot);
    await db.transaction((state) => {
      tableRows(state, "chat_sessions").push({
        id: "chat",
        thread_id: "thread",
      });
      for (const id of ["asset-a", "asset-b"])
        tableRows(state, "asset_objects").push({
          id,
          bucket: "project-assets",
          object_path: `workspace/${id}.png`,
        });
    });
    const config = { configurable: { thread_id: "thread", checkpoint_ns: "" } };
    const first = emptyCheckpoint();
    const content = "large conversation ".repeat(20_000);
    first.channel_values = {
      messages: [new AIMessage(content)],
      media: { assetId: "asset-a" },
    };
    const saved = await checkpointer.put(
      config,
      first,
      { source: "input", step: -1, parents: {} },
      {},
    );
    await checkpointer.putWrites(
      saved,
      [["output", { assetId: "asset-b" }]],
      "task-1",
    );
    await db.transaction((state) => {
      expect(tableRows(state, "checkpoint_assets")[0]?.values).toEqual([
        "asset-a",
        "asset-b",
      ]);
    });
    let next = saved;
    for (let step = 0; step < 5; step++) {
      const checkpoint = emptyCheckpoint();
      checkpoint.channel_values = {
        messages: [new AIMessage(content)],
        media: { assetId: "asset-b" },
      };
      next = await checkpointer.put(
        next,
        checkpoint,
        { source: "loop", step, parents: {} },
        {},
      );
    }
    await db.transaction((state) => {
      expect(tableRows(state, "checkpoint_assets")).toEqual([
        {
          id: "thread:thread",
          thread_id: "thread",
          values: ["asset-b"],
        },
      ]);
      expect(tableRows(state, "asset_references")).toHaveLength(1);
      expect(
        tableRows(state, "asset_objects").find(
          (asset) => asset.id === "asset-b",
        )?.deleted_at,
      ).toBeNull();
      expect(
        tableRows(state, "asset_objects").find(
          (asset) => asset.id === "asset-a",
        )?.delete_scheduled_at,
      ).toEqual(expect.any(String));
    });
    next = await checkpointer.put(
      next,
      emptyCheckpoint(),
      { source: "loop", step: 5, parents: {} },
      {},
    );
    await db.transaction((state) => {
      expect(tableRows(state, "checkpoint_assets")[0]?.values).toEqual([]);
      expect(tableRows(state, "asset_references")).toEqual([]);
    });
    const restarted = await createAgentPersistenceService({
      dataRoot,
    }).getPersistence();
    assert(restarted);
    const old = await restarted.checkpointer.getTuple(saved);
    expect(old?.checkpoint.channel_values.messages).toEqual([
      expect.objectContaining({ content }),
    ]);
    expect(old?.pendingWrites).toContainEqual([
      "task-1",
      "output",
      { assetId: "asset-b" },
    ]);
    expect((await restarted.checkpointer.getTuple(config))?.config).toEqual(
      next,
    );
  });
});
