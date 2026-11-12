import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser, LocalClient } from "../../database/user.js";
import { createWorkflowCanvasService } from "./workflow-canvas-service.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "member@example.test",
  accessToken: "token",
  userMetadata: {},
};
const canvasId = "11111111-1111-4111-8111-111111111111";
const content = {
  format: "loomic-workflow" as const,
  version: 1 as const,
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
};

function setup() {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    single: vi.fn(),
  };
  const get = vi.fn();
  const prepare = vi.fn(() => ({ get }));
  const client = {
    database: { ready: vi.fn(), sqlite: { prepare } },
    from: vi.fn(() => query),
  } as unknown as LocalClient;
  const createUserClient = vi.fn(() => client);
  return {
    query,
    get,
    prepare,
    service: createWorkflowCanvasService({ createUserClient }),
  };
}

describe("workflow canvas storage", () => {
  it("recovers a job enqueued before the browser saved its ID", async () => {
    const { query, service, get, prepare } = setup();
    query.single.mockResolvedValue({
      data: {
        id: canvasId,
        name: "Workflow",
        project_id: "22222222-2222-4222-8222-222222222222",
        content: {
          ...content,
          nodes: [
            {
              id: "generator",
              type: "image-generator",
              position: { x: 0, y: 0 },
              data: { label: "图片生成", status: "queued", outputs: [] },
            },
          ],
        },
        version: 1,
        canvas_type: "workflow",
      },
      error: null,
    });
    get.mockReturnValue({ id: "queued-job" });
    await service.getCanvas(user, canvasId);
    expect(prepare).not.toHaveBeenCalled();
    const loaded = await service.getCanvas(user, canvasId, true);
    expect(loaded.content.nodes[0]?.data.jobId).toBe("queued-job");
    expect(get).toHaveBeenCalledWith(canvasId, "generator", "image_generation");
  });

  it("loads only workflow canvases", async () => {
    const { query, service } = setup();
    query.single.mockResolvedValue({
      data: {
        id: canvasId,
        name: "Main Canvas",
        project_id: "22222222-2222-4222-8222-222222222222",
        content,
        version: 1,
        canvas_type: "workflow",
      },
      error: null,
    });

    await expect(service.getCanvas(user, canvasId)).resolves.toMatchObject({
      id: canvasId,
      canvasType: "workflow",
      content,
    });

    query.single.mockResolvedValue({
      data: { canvas_type: "excalidraw" },
      error: null,
    });
    await expect(service.getCanvas(user, canvasId)).rejects.toMatchObject({
      code: "canvas_type_mismatch",
      statusCode: 409,
    });
  });

  it("saves workflow content with version checks and type isolation", async () => {
    const { query, service } = setup();
    query.single
      .mockResolvedValueOnce({
        data: { version: 2, canvas_type: "workflow" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { version: 3 }, error: null });

    await expect(
      service.saveCanvasContent(user, canvasId, content, 2),
    ).resolves.toEqual({ version: 3 });
    expect(query.update).toHaveBeenCalledWith(
      expect.objectContaining({ content, version: 3 }),
    );
    expect(query.eq).toHaveBeenCalledWith("canvas_type", "workflow");

    query.single.mockResolvedValueOnce({
      data: { version: 3, canvas_type: "excalidraw" },
      error: null,
    });
    await expect(
      service.saveCanvasContent(user, canvasId, content, 3),
    ).rejects.toMatchObject({ code: "canvas_type_mismatch" });
    expect(query.update).toHaveBeenCalledTimes(1);
  });

  it("rejects stale saves before updating the canvas", async () => {
    const { query, service } = setup();
    query.single.mockResolvedValue({
      data: { version: 4, canvas_type: "workflow" },
      error: null,
    });

    await expect(
      service.saveCanvasContent(user, canvasId, content, 3),
    ).rejects.toMatchObject({
      code: "canvas_version_conflict",
      statusCode: 409,
    });
    expect(query.update).not.toHaveBeenCalled();
  });

  it("rejects missing canvases on load and save", async () => {
    const { query, service } = setup();
    query.single.mockResolvedValue({ data: null, error: null });
    await expect(service.getCanvas(user, canvasId)).rejects.toMatchObject({
      code: "canvas_not_found",
      statusCode: 404,
    });
    await expect(
      service.saveCanvasContent(user, canvasId, content, 1),
    ).rejects.toMatchObject({ code: "canvas_not_found", statusCode: 404 });
    expect(query.update).not.toHaveBeenCalled();
  });

  it("rejects corrupt stored content and invalid writes without overwriting data", async () => {
    const { query, service } = setup();
    query.single.mockResolvedValue({
      data: { canvas_type: "workflow", content: { nodes: "corrupt" } },
      error: null,
    });
    await expect(service.getCanvas(user, canvasId)).rejects.toMatchObject({
      code: "invalid_content",
      statusCode: 500,
    });
    await expect(
      service.saveCanvasContent(user, canvasId, { ...content, nodes: "bad" }),
    ).rejects.toMatchObject({ code: "invalid_content", statusCode: 400 });
    expect(query.update).not.toHaveBeenCalled();
    expect(query.single).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["PGRST116", "canvas_version_conflict", 409],
    ["SQLITE_FULL", "canvas_save_failed", 500],
  ])(
    "handles a write failure (%s) after reading the current version",
    async (errorCode, code, statusCode) => {
      const { query, service } = setup();
      query.single
        .mockResolvedValueOnce({
          data: { version: 2, canvas_type: "workflow" },
          error: null,
        })
        .mockResolvedValueOnce({ data: null, error: { code: errorCode } });
      await expect(
        service.saveCanvasContent(user, canvasId, content, 2),
      ).rejects.toMatchObject({ code, statusCode });
      expect(query.eq).toHaveBeenCalledWith("version", 2);
    },
  );
});
