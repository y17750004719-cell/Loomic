import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createFileQueue } from "./file-queue.js";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});

it("persists messages and gives each worker an exclusive visibility lease", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-queue-"));
  roots.push(root);
  const first = createFileQueue(root);
  const second = createFileQueue(root);
  const id = await first.send("images", { job_id: "job-1" });
  const claims = await Promise.all([
    first.read("images", 60, 1),
    second.read("images", 60, 1),
  ]);
  expect(claims.flat()).toHaveLength(1);
  expect(claims.flat()[0]?.msg_id).toBe(id);
  await first.setVt("images", id, -1);
  const restarted = createFileQueue(root);
  expect((await restarted.read("images", 60, 1))[0]?.read_ct).toBe(2);
  expect(await restarted.deleteMsg("images", id)).toBe(true);
  expect(await first.read("images", 60, 1)).toEqual([]);
});

it("honors delayed delivery and stops polling on shutdown", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-queue-"));
  roots.push(root);
  const queue = createFileQueue(root);
  const id = await queue.send("images", {}, 60);
  expect(await queue.readWithPoll("images", 60, 1, 0)).toEqual([]);
  expect(await queue.archive("images", id)).toBe(true);
  expect(await queue.archive("images", id)).toBe(false);
  await queue.shutdown();
  expect(await queue.readWithPoll("images", 60, 1)).toEqual([]);
});
