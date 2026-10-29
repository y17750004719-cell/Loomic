import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { writeLocalAsset } from "../uploads/upload-service.js";
import { deleteUnusedAssetsForProject } from "./canvas-asset-cleanup.js";

function fixture() {
  const remove = vi.fn().mockResolvedValue({ error: null });
  const eq = vi.fn().mockResolvedValue({ error: null });
  const range = vi.fn().mockResolvedValue({
    data: [
      {
        bucket: "project-assets",
        object_path: "workspace/generated/own.png",
        asset_id: "own",
        referenced: false,
      },
      {
        bucket: "project-assets",
        object_path: "workspace/generated/shared.png",
        asset_id: "shared",
        referenced: true,
      },
      {
        bucket: "project-assets",
        object_path: "workspace/canvas-files/canvas/file.png",
        asset_id: null,
        referenced: false,
      },
    ],
    error: null,
    count: 3,
  });
  const order = vi.fn(() => ({ range }));
  const admin = {
    operation: vi.fn(() => ({ order })),
    storage: { from: vi.fn(() => ({ remove })) },
    from: vi.fn(() => ({ delete: vi.fn(() => ({ eq })) })),
  };
  return { admin, remove, eq, range };
}

describe("project asset cleanup", () => {
  it("checks references once per project, preserves shared assets and deletes path-only files", async () => {
    const { admin, remove, eq } = fixture();
    await expect(
      deleteUnusedAssetsForProject(admin as never, "project"),
    ).resolves.toEqual({ deleted: 2, skipped: 1, failed: 0 });
    expect(admin.operation).toHaveBeenCalledExactlyOnceWith(
      "get_project_asset_cleanup_candidates",
      { p_project_id: "project" },
      { count: "exact" },
    );
    expect(remove).toHaveBeenCalledTimes(2);
    expect(eq).toHaveBeenCalledExactlyOnceWith("id", "own");
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(
      eq.mock.invocationCallOrder[0] as number,
    );
  });

  it("never deletes metadata after a storage error and continues with later assets", async () => {
    const { admin, remove, eq } = fixture();
    remove.mockResolvedValueOnce({ error: { message: "unavailable" } });
    await expect(
      deleteUnusedAssetsForProject(admin as never, "project"),
    ).resolves.toEqual({ deleted: 1, skipped: 1, failed: 1 });
    expect(eq).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("counts database deletion failures and continues", async () => {
    const { admin, eq } = fixture();
    eq.mockResolvedValueOnce({ error: { message: "database unavailable" } });
    await expect(
      deleteUnusedAssetsForProject(admin as never, "project"),
    ).resolves.toEqual({ deleted: 1, skipped: 1, failed: 1 });
  });

  it("fails closed when the reference query fails", async () => {
    const { admin, remove, range } = fixture();
    range.mockResolvedValueOnce({
      data: null,
      error: { message: "unavailable" },
    });
    await expect(
      deleteUnusedAssetsForProject(admin as never, "project"),
    ).rejects.toThrow("Project asset cleanup query failed");
    expect(remove).not.toHaveBeenCalled();
    expect(admin.from).not.toHaveBeenCalled();
  });

  it("reads all pages before deleting, even when the API caps a page below the requested size", async () => {
    const { admin, remove, range } = fixture();
    const asset = {
      bucket: "project-assets",
      object_path: "workspace/generated/own.png",
      asset_id: "own",
      referenced: false,
    };
    range
      .mockResolvedValueOnce({ data: [asset], error: null, count: 2 })
      .mockImplementationOnce(async () => {
        expect(remove).not.toHaveBeenCalled();
        return {
          data: [{ ...asset, object_path: "workspace/generated/second.png" }],
          error: null,
          count: 2,
        };
      });
    await expect(
      deleteUnusedAssetsForProject(admin as never, "project"),
    ).resolves.toEqual({ deleted: 2, skipped: 0, failed: 0 });
    expect(range.mock.calls).toEqual([
      [0, 999],
      [1, 1000],
    ]);
  });

  it("preserves every file if a later page fails", async () => {
    const { admin, remove, range } = fixture();
    range
      .mockResolvedValueOnce({
        data: [
          {
            bucket: "project-assets",
            object_path: "workspace/file.png",
            asset_id: null,
            referenced: false,
          },
        ],
        error: null,
        count: 2,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { message: "unavailable" },
        count: null,
      });
    await expect(
      deleteUnusedAssetsForProject(admin as never, "project"),
    ).rejects.toThrow("Project asset cleanup query failed");
    expect(remove).not.toHaveBeenCalled();
  });

  it("removes local files without touching Supabase Storage", async () => {
    const { admin, eq } = fixture();
    const root = await mkdtemp(join(tmpdir(), "loomic-asset-cleanup-"));
    try {
      await writeLocalAsset(
        root,
        "project-assets",
        "workspace/generated/own.png",
        Buffer.from("own"),
      );
      await writeLocalAsset(
        root,
        "project-assets",
        "workspace/generated/shared.png",
        Buffer.from("shared"),
      );
      await expect(
        deleteUnusedAssetsForProject(admin as never, "project", root),
      ).resolves.toEqual({ deleted: 2, skipped: 1, failed: 0 });
      await expect(
        readFile(join(root, "project-assets/workspace/generated/own.png")),
      ).rejects.toMatchObject({ code: "ENOENT" });
      await expect(
        readFile(
          join(root, "project-assets/workspace/generated/shared.png"),
          "utf8",
        ),
      ).resolves.toBe("shared");
      expect(admin.storage.from).not.toHaveBeenCalled();
      expect(eq).toHaveBeenCalledWith("id", "own");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each([
    "workspace/canvas-files/../../outside.png",
    "/absolute.png",
    "workspace/./file.png",
    "workspace\\file.png",
  ])("rejects an unsafe stored path: %s", async (object_path) => {
    const { admin, remove, range } = fixture();
    range.mockResolvedValueOnce({
      data: [
        {
          bucket: "project-assets",
          object_path,
          asset_id: "own",
          referenced: false,
        },
      ],
      error: null,
      count: 1,
    });
    await expect(
      deleteUnusedAssetsForProject(admin as never, "project"),
    ).resolves.toEqual({ deleted: 0, skipped: 0, failed: 1 });
    expect(remove).not.toHaveBeenCalled();
    expect(admin.from).not.toHaveBeenCalled();
  });
});
