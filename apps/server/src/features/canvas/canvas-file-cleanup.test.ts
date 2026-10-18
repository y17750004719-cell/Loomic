import { describe, expect, it, vi } from "vitest";

import { cleanupOrphanedCanvasFiles } from "./canvas-file-cleanup.js";

describe("canvas file cleanup", () => {
  it("removes storage files before deleting their metadata", async () => {
    const remove = vi.fn().mockResolvedValue({ error: null });
    const deleteQuery = {
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const admin = {
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            bucket: "project-assets",
            object_path: "workspace/canvas-files/x.png",
            asset_id: "asset-1",
          },
        ],
        error: null,
      }),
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
});
