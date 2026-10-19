import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { migrateLocalStorage } from "./migrate-local-storage.js";
import { readLocalAsset, writeLocalAsset } from "./upload-service.js";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});

function client() {
  const storage = {
    list: vi.fn(async (prefix: string) => ({
      data: prefix
        ? [{ id: "object-1", name: "image.png", metadata: { size: 3 } }]
        : [{ id: null, name: "folder" }],
      error: null,
    })),
    download: vi.fn(async () => ({ data: new Blob(["png"]), error: null })),
  };
  return {
    storage: {
      listBuckets: vi.fn(async () => ({
        data: [{ id: "project-assets" }],
        error: null,
      })),
      from: () => storage,
    },
  };
}

it("copies nested objects and verifies repeat runs without overwriting", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-migration-"));
  roots.push(root);
  const source = client();
  expect(await migrateLocalStorage(source as never, root)).toEqual({
    copied: 1,
    existing: 0,
  });
  expect(
    await readLocalAsset(root, "project-assets", "folder/image.png"),
  ).toEqual(Buffer.from("png"));
  expect(await migrateLocalStorage(source as never, root)).toEqual({
    copied: 0,
    existing: 1,
  });
  await writeLocalAsset(
    root,
    "project-assets",
    "folder/image.png",
    Buffer.from("local"),
    true,
  );
  await expect(migrateLocalStorage(source as never, root)).rejects.toThrow(
    "conflicts",
  );
  expect(
    await readLocalAsset(root, "project-assets", "folder/image.png"),
  ).toEqual(Buffer.from("local"));
});

it("does not write incomplete downloads", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-migration-"));
  roots.push(root);
  const source = client();
  source.storage
    .from()
    .download.mockResolvedValue({ data: new Blob(["x"]), error: null });
  await expect(migrateLocalStorage(source as never, root)).rejects.toThrow(
    "invalid size",
  );
  await expect(
    readLocalAsset(root, "project-assets", "folder/image.png"),
  ).rejects.toMatchObject({ code: "ENOENT" });
});
