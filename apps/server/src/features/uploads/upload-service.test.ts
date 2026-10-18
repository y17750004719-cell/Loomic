import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser } from "../../supabase/user.js";
import { createUploadService } from "./upload-service.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "user@example.test",
  accessToken: "token",
  userMetadata: {},
};

describe("upload service", () => {
  it("requires a canvas to belong to the supplied project before upload", async () => {
    const upload = vi.fn();
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { project_id: "project-other" },
        error: null,
      }),
    };
    const service = createUploadService({
      createUserClient: () =>
        ({
          from: () => query,
          storage: { from: () => ({ upload }) },
        }) as never,
    });

    await expect(
      service.uploadFile(user, {
        bucket: "project-assets",
        fileName: "image.png",
        fileBuffer: Buffer.from("png"),
        mimeType: "image/png",
        workspaceId: "workspace-1",
        projectId: "project-1",
        canvasId: "canvas-1",
      }),
    ).rejects.toMatchObject({ code: "upload_failed", statusCode: 400 });
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects an untrusted MIME type before touching storage", async () => {
    const upload = vi.fn();
    const service = createUploadService({
      createUserClient: () =>
        ({
          storage: { from: () => ({ upload }) },
        }) as never,
    });

    await expect(
      service.uploadFile(user, {
        bucket: "project-assets",
        fileName: "payload.txt",
        fileBuffer: Buffer.from("not an image"),
        mimeType: "text/plain",
        workspaceId: "workspace-1",
      }),
    ).rejects.toMatchObject({
      code: "upload_failed",
      statusCode: 400,
    });
    expect(upload).not.toHaveBeenCalled();
  });

  it("removes the object and metadata when signed URL creation fails", async () => {
    const remove = vi.fn().mockResolvedValue({ error: null });
    const deleteAsset = vi.fn().mockReturnThis();
    const client = {
      storage: {
        from: vi.fn(() => ({
          upload: vi.fn().mockResolvedValue({ error: null }),
          remove,
          createSignedUrl: vi.fn().mockResolvedValue({
            data: null,
            error: { message: "storage unavailable" },
          }),
        })),
      },
      from: vi.fn(() => ({
        insert: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({
          data: {
            id: "asset-1",
            bucket: "project-assets",
            object_path: "workspace-1/1-image.png",
            mime_type: "image/png",
            byte_size: 68,
            workspace_id: "workspace-1",
            project_id: null,
            created_at: new Date().toISOString(),
          },
          error: null,
        }),
        delete: deleteAsset,
        eq: vi.fn().mockResolvedValue({ error: null }),
      })),
    };
    const service = createUploadService({
      createUserClient: () => client as never,
    });
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );

    await expect(
      service.uploadFile(user, {
        bucket: "project-assets",
        fileName: "image.png",
        fileBuffer: png,
        mimeType: "image/png",
        workspaceId: "workspace-1",
      }),
    ).rejects.toMatchObject({ code: "upload_failed" });
    expect(remove).toHaveBeenCalledWith([expect.stringContaining("image.png")]);
    expect(deleteAsset).toHaveBeenCalled();
  });
});
