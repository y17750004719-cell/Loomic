import { describe, expect, it, vi } from "vitest";

import { cleanupOrphanedCanvasFiles } from "./canvas-file-cleanup.js";

describe("canvas file cleanup", () => {
  it("removes storage files before deleting their metadata", async () => {
    const remove = vi.fn().mockResolvedValue({ error: null });
    const deleteQuery = {
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const query = {
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({
        data: [
          {
            bucket: "project-assets",
            object_path: "workspace/canvas-files/x.png",
            asset_id: "asset-1",
          },
        ],
        error: null,
        count: 1,
      }),
    };
    const admin = {
      operation: vi.fn(() => query),
      storage: { from: vi.fn(() => ({ remove })) },
      from: vi.fn(() => deleteQuery),
    };

    await expect(cleanupOrphanedCanvasFiles(admin as never)).resolves.toEqual({
      markedForDeletion: 1,
      deleted: 1,
    });
    expect(remove).toHaveBeenCalledWith(["workspace/canvas-files/x.png"]);
    expect(deleteQuery.eq).toHaveBeenCalledWith("id", "asset-1");
  });

  it("reads every page before deleting files and reports per-file failures", async () => {
    const asset = (id: string) => ({
      bucket: "project-assets",
      object_path: `workspace/canvas-files/${id}.png`,
      asset_id: id,
    });
    const range = vi
      .fn()
      .mockResolvedValueOnce({ data: [asset("one")], error: null, count: 2 })
      .mockResolvedValueOnce({ data: [asset("two")], error: null, count: 2 });
    const remove = vi.fn().mockImplementation(async () => {
      expect(range).toHaveBeenCalledTimes(2);
      return { error: new Error("Storage unavailable") };
    });
    const admin = {
      operation: vi.fn(() => ({ order: () => ({ range }) })),
      storage: { from: () => ({ remove }) },
      from: vi.fn(),
    };
    await expect(cleanupOrphanedCanvasFiles(admin as never)).resolves.toEqual({
      markedForDeletion: 2,
      deleted: 0,
    });
    expect(range.mock.calls).toEqual([
      [0, 999],
      [1, 1000],
    ]);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it("deletes nothing when a later candidate page fails", async () => {
    const range = vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          {
            bucket: "project-assets",
            object_path: "workspace/canvas-files/one.png",
            asset_id: "one",
          },
        ],
        error: null,
        count: 2,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { message: "Query failed" },
        count: null,
      });
    const from = vi.fn();
    const admin = {
      operation: () => ({ order: () => ({ range }) }),
      storage: { from },
    };
    await expect(cleanupOrphanedCanvasFiles(admin as never)).rejects.toThrow(
      "Canvas cleanup query failed",
    );
    expect(from).not.toHaveBeenCalled();
  });
});
