import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AIMessage } from "@langchain/core/messages";
import { emptyCheckpoint } from "@langchain/langgraph-checkpoint";
import { afterEach, describe, expect, it } from "vitest";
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
});
