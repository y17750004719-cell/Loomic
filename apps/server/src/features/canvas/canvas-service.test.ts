import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CanvasContent } from "@loomic/shared";
import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser } from "../../database/user.js";
import { createCanvasService } from "./canvas-service.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "member@example.test",
  accessToken: "token",
  userMetadata: {},
};
const canvasId = "11111111-1111-4111-8111-111111111111";
const workspaceId = "22222222-2222-4222-8222-222222222222";
const content: CanvasContent = {
  elements: [],
  appState: {},
  files: {
    image1: {
      id: "image1",
      dataURL:
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      mimeType: "image/png",
    },
  },
};

function setup(localStorageRoot?: string) {
  const canvas = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    single: vi
      .fn()
      .mockResolvedValueOnce({
        data: { project_id: "project-1", version: 1 },
        error: null,
      })
      .mockResolvedValue({ data: { id: canvasId }, error: null }),
  };
  const project = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi
      .fn()
      .mockResolvedValue({ data: { workspace_id: workspaceId }, error: null }),
  };
  const assetObject = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: {
        bucket: "project-assets",
        object_path: `${workspaceId}/generated/poster.png`,
      },
      error: null,
    }),
  };
  const upload = vi.fn().mockResolvedValue({ error: null });
  const createSignedUrl = vi.fn().mockImplementation(async (path: string) => ({
    data: { signedUrl: `https://storage.example.test/${path}` },
    error: null,
  }));
  const list = vi.fn().mockResolvedValue({ data: [], error: null });
  const remove = vi.fn().mockResolvedValue({ error: null });
  const backgroundJobs = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [], error: null }),
  };
  const client = {
    from: vi.fn((table) =>
      table === "canvases"
        ? canvas
        : table === "asset_objects"
          ? assetObject
          : table === "background_jobs"
            ? backgroundJobs
            : project,
    ),
    storage: {
      from: vi.fn(() => ({ upload, createSignedUrl, list, remove })),
    },
  };
  const logger = { error: vi.fn() };
  const createUserClient = vi.fn(() => client as never);
  const service = createCanvasService({
    createUserClient,
    logger,
    ...(localStorageRoot
      ? { localStorageRoot, localBaseUrl: "http://localhost:3001" }
      : {}),
  });
  return {
    service,
    client,
    canvas,
    project,
    assetObject,
    upload,
    createSignedUrl,
    list,
    remove,
    backgroundJobs,
    logger,
    createUserClient,
  };
}

describe("canvas storage", () => {
  it("preserves native element connections through storage and reload", async () => {
    const { service, canvas } = setup();
    const elements = [
      { id: "first", type: "image" },
      {
        id: "second",
        type: "rectangle",
        customData: { type: "image-generator" },
      },
    ];
    const connections = [
      {
        id: "edge",
        fromElementId: "first",
        toElementId: "second",
        dataType: "image" as const,
      },
    ];
    await service.saveCanvasContent(user, canvasId, {
      ...content,
      elements,
      connections,
    });
    const saved = canvas.update.mock.calls[0]?.[0].content;
    expect(saved).toMatchObject({ elements, connections });
    canvas.single.mockReset().mockResolvedValue({
      data: {
        id: canvasId,
        name: "Canvas",
        project_id: "project-1",
        content: saved,
        version: 2,
        files_recovered: true,
      },
      error: null,
    });
    expect(
      (await service.getCanvas(user, canvasId)).content.connections,
    ).toEqual(connections);
  });

  it("rejects malformed, mismatched, and dangling connections before file uploads", async () => {
    const { service, upload } = setup();
    for (const connections of [
      [
        {
          id: "edge",
          fromElementId: "first",
          toElementId: "missing",
          dataType: "image",
        },
      ],
      [
        {
          id: "edge",
          fromElementId: "first",
          toElementId: "second",
          dataType: "video",
        },
      ],
      [{ id: "edge", fromElementId: "first" }],
    ]) {
      await expect(
        service.saveCanvasContent(user, canvasId, {
          ...content,
          elements: [
            { id: "first", type: "image" },
            { id: "second", type: "image" },
          ],
          connections,
        }),
      ).rejects.toMatchObject({ code: "invalid_content", statusCode: 400 });
    }
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects stale versions before uploading files", async () => {
    const { service, canvas, upload, project } = setup();
    canvas.single.mockReset().mockResolvedValue({
      data: { project_id: "project-1", version: 3 },
      error: null,
    });

    await expect(
      service.saveCanvasContent(user, canvasId, content, 2),
    ).rejects.toMatchObject({
      code: "canvas_version_conflict",
      statusCode: 409,
    });
    expect(upload).not.toHaveBeenCalled();
    expect(project.single).not.toHaveBeenCalled();
  });

  it("saves files under the canvas workspace and verifies the updated row", async () => {
    const { service, canvas, project, upload, createUserClient } = setup();
    await service.saveCanvasContent(user, canvasId, content);

    expect(createUserClient).toHaveBeenCalledWith(user.accessToken);
    expect(project.eq).toHaveBeenCalledWith("id", "project-1");
    expect(upload).toHaveBeenCalledWith(
      `${workspaceId}/canvas-files/${canvasId}/image1.png`,
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
      { contentType: "image/png", upsert: true },
    );
    expect(canvas.update).toHaveBeenCalledWith({
      content: {
        ...content,
        files: {
          image1: {
            ...content.files?.image1,
            dataURL: `oss://project-assets/${workspaceId}/canvas-files/${canvasId}/image1.png`,
          },
        },
      },
      version: 2,
      updated_at: expect.any(String),
    });
    expect(canvas.select).toHaveBeenLastCalledWith("version");
    expect(canvas.single).toHaveBeenCalledTimes(2);
    expect(content.files?.image1?.dataURL).toBe(
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    );
  });

  it("writes canvas files locally without using Supabase Storage", async () => {
    const root = await mkdtemp(join(tmpdir(), "loomic-canvas-files-"));
    try {
      const { service, canvas, upload } = setup(root);
      await service.saveCanvasContent(user, canvasId, content);

      const path = `${workspaceId}/canvas-files/${canvasId}/image1.png`;
      await expect(
        readFile(join(root, "project-assets", path)),
      ).resolves.toEqual(
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      );
      expect(upload).not.toHaveBeenCalled();
      expect(canvas.update).toHaveBeenCalledWith(
        expect.objectContaining({
          content: expect.objectContaining({
            files: {
              image1: expect.objectContaining({
                dataURL: `oss://project-assets/${path}`,
              }),
            },
          }),
        }),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("reports upload diagnostics and never updates the canvas after upload failure", async () => {
    const { service, upload, canvas, logger } = setup();
    const error = {
      code: "42501",
      message: "RLS denied",
      details: "private diagnostic",
    };
    upload.mockResolvedValue({ error });
    await expect(
      service.saveCanvasContent(user, canvasId, content),
    ).rejects.toMatchObject({
      code: "canvas_save_failed",
      message: "Unable to save canvas.",
      statusCode: 500,
    });
    expect(canvas.update).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      { canvasId, stage: "file_upload", ...error },
      "canvas.save failed",
    );
  });

  it("rolls back uploaded files when the canvas update fails", async () => {
    const { service, canvas, remove } = setup();
    canvas.single
      .mockReset()
      .mockResolvedValueOnce({
        data: { project_id: "project-1", version: 1 },
        error: null,
      })
      .mockResolvedValue({
        data: null,
        error: { code: "42501", message: "Permission denied" },
      });

    await expect(
      service.saveCanvasContent(user, canvasId, content),
    ).rejects.toMatchObject({ code: "canvas_save_failed" });
    expect(remove).toHaveBeenCalledWith([
      `${workspaceId}/canvas-files/${canvasId}/image1.png`,
    ]);
  });

  it.each([
    [null, "canvas_update", "canvas_version_conflict"],
    [
      { code: "PGRST116", message: "No rows", details: "0 rows" },
      "canvas_update",
      "canvas_version_conflict",
    ],
    [
      { code: "42501", message: "Permission denied", details: "policy" },
      "canvas_update",
      "canvas_save_failed",
    ],
  ])(
    "rejects an unsuccessful canvas update (%s)",
    async (error, stage, code) => {
      const { service, canvas, logger } = setup();
      canvas.single
        .mockReset()
        .mockResolvedValueOnce({
          data: { project_id: "project-1", version: 1 },
          error: null,
        })
        .mockResolvedValue({ data: null, error });
      await expect(
        service.saveCanvasContent(user, canvasId, {
          elements: [],
          appState: {},
          files: {},
        }),
      ).rejects.toMatchObject({ code });
      if (code === "canvas_save_failed") {
        expect(logger.error).toHaveBeenCalledWith(
          expect.objectContaining({ canvasId, stage }),
          "canvas.save failed",
        );
      }
    },
  );

  it("does not upload anything if the canvas is invisible to the caller", async () => {
    const { service, canvas, upload, project } = setup();
    canvas.single.mockReset().mockResolvedValue({
      data: null,
      error: { code: "PGRST116", message: "No rows" },
    });
    await expect(
      service.saveCanvasContent(user, canvasId, content),
    ).rejects.toMatchObject({ code: "canvas_not_found" });
    expect(upload).not.toHaveBeenCalled();
    expect(project.single).not.toHaveBeenCalled();
    expect(canvas.update).not.toHaveBeenCalled();
  });

  it("resolves both new and legacy OSS paths without re-uploading markers", async () => {
    const { service, canvas, createSignedUrl, upload } = setup();
    const paths = [
      `${workspaceId}/canvas-files/${canvasId}/new.png`,
      `canvas-files/${canvasId}/old.png`,
    ];
    const stored: CanvasContent = {
      elements: [],
      appState: {},
      files: Object.fromEntries(
        paths.map((path, index) => [
          String(index),
          { dataURL: `oss://project-assets/${path}` },
        ]),
      ),
    };
    canvas.single.mockReset().mockResolvedValue({
      data: {
        id: canvasId,
        name: "Canvas",
        project_id: "project-1",
        content: stored,
      },
      error: null,
    });
    const result = await service.getCanvas(user, canvasId);
    for (const [index, path] of paths.entries()) {
      expect(createSignedUrl).toHaveBeenCalledWith(path, 3600);
      expect(result.content.files?.[String(index)]).toMatchObject({
        storageUrl: `https://storage.example.test/${path}`,
      });
    }
    await service.saveCanvasContent(user, canvasId, stored);
    expect(upload).not.toHaveBeenCalled();
  });

  it("resolves asset ID markers and does not re-upload the referenced asset", async () => {
    const { service, canvas, assetObject, createSignedUrl, upload } = setup();
    const objectPath = `${workspaceId}/generated/poster.png`;
    const stored: CanvasContent = {
      elements: [],
      appState: {},
      files: {
        image: {
          id: "image",
          dataURL: "oss://asset-123",
          mimeType: "image/png",
        },
      },
    };
    canvas.single.mockReset().mockResolvedValue({
      data: {
        id: canvasId,
        name: "Canvas",
        project_id: "project-1",
        content: stored,
      },
      error: null,
    });
    assetObject.maybeSingle.mockResolvedValue({
      data: { bucket: "project-assets", object_path: objectPath },
      error: null,
    });

    const result = await service.getCanvas(user, canvasId);

    expect(assetObject.eq).toHaveBeenCalledWith("id", "asset-123");
    expect(createSignedUrl).toHaveBeenCalledWith(objectPath, 3600);
    expect(result.content.files?.image).toMatchObject({
      dataURL: "oss://asset-123",
      storageUrl: `https://storage.example.test/${objectPath}`,
    });
    await service.saveCanvasContent(user, canvasId, stored);
    expect(upload).not.toHaveBeenCalled();
  });

  it("recovers files missing from the files map by their image file IDs", async () => {
    const { service, canvas, list, createSignedUrl, backgroundJobs } = setup();
    const stored: CanvasContent = {
      elements: [{ id: "element-1", type: "image", fileId: "image-1" }],
      appState: {},
      files: {},
    };
    canvas.single.mockReset().mockResolvedValue({
      data: {
        id: canvasId,
        name: "Canvas",
        project_id: "project-1",
        content: stored,
      },
      error: null,
    });
    list.mockResolvedValue({
      data: [{ name: "image-1.webp" }],
      error: null,
    });

    const result = await service.getCanvas(user, canvasId);

    expect(list).toHaveBeenCalledWith(
      `${workspaceId}/canvas-files/${canvasId}`,
      { limit: 1000 },
    );
    expect(createSignedUrl).toHaveBeenCalledWith(
      `${workspaceId}/canvas-files/${canvasId}/image-1.webp`,
      3600,
    );
    expect(result.content.files?.["image-1"]).toMatchObject({
      storageUrl: `https://storage.example.test/${workspaceId}/canvas-files/${canvasId}/image-1.webp`,
      mimeType: "image/webp",
    });
  });

  it("recovers generated files from successful image jobs by title", async () => {
    const { service, canvas, list, createSignedUrl, backgroundJobs } = setup();
    const stored: CanvasContent = {
      elements: [
        {
          id: "element-1",
          type: "image",
          fileId: "image-1",
          customData: { title: "Recovered Poster" },
        },
      ],
      appState: {},
      files: {},
    };
    canvas.single.mockReset().mockResolvedValue({
      data: {
        id: canvasId,
        name: "Canvas",
        project_id: "project-1",
        content: stored,
      },
      error: null,
    });
    list.mockResolvedValue({ data: [], error: null });
    backgroundJobs.limit.mockResolvedValue({
      data: [
        {
          id: "job-1",
          created_at: "2026-10-17T04:25:45.030Z",
          payload: { title: "Recovered Poster" },
          result: {
            object_path: `${workspaceId}/generated/poster.png`,
            mime_type: "image/png",
          },
        },
      ],
      error: null,
    });

    const result = await service.getCanvas(user, canvasId);
    const recoveryQueries = backgroundJobs.limit.mock.calls.length;
    await service.getCanvas(user, canvasId);

    expect(createSignedUrl).toHaveBeenCalledWith(
      `${workspaceId}/generated/poster.png`,
      3600,
    );
    expect(result.content.files?.["image-1"]).toMatchObject({
      dataURL: `oss://project-assets/${workspaceId}/generated/poster.png`,
      storageUrl: `https://storage.example.test/${workspaceId}/generated/poster.png`,
      mimeType: "image/png",
    });
    expect(backgroundJobs.limit).toHaveBeenCalledTimes(recoveryQueries);
  });
});
