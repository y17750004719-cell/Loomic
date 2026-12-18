import { describe, expect, it, vi } from "vitest";
import {
  createInspectCanvasTool,
  runInspectCanvas,
} from "../../../../apps/server/src/agent/tools/inspect-canvas.js";

describe("read-only canvas inspection", () => {
  it("queries only the run canvas and returns summaries without file data", async () => {
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      maybeSingle: vi.fn(async () => ({
        data: {
          name: "Demo",
          version: 3,
          content: {
            format: "loomic-workflow",
            version: 1,
            nodes: [
              {
                id: "image-1",
                type: "image-generator",
                position: { x: 10, y: 20 },
                data: { label: "Image", prompt: "Hello", private: "hidden" },
              },
              {
                id: "text-1",
                type: "text",
                position: { x: 0, y: 0 },
                data: { label: "Script", text: `${"x".repeat(4_000)}!` },
              },
            ],
            edges: [],
            viewport: { x: 0, y: 0, zoom: 1 },
          },
        },
        error: null,
      })),
    };
    const from = vi.fn(() => query);
    const result = await runInspectCanvas({ from } as never, "canvas-1");
    expect(query.eq).toHaveBeenCalledWith("id", "canvas-1");
    expect(result).toMatchObject({
      canvasType: "workflow",
      name: "Demo",
      version: 3,
      nodeCount: 2,
      nodes: [
        {
          id: "image-1",
          type: "image-generator",
          position: { x: 10, y: 20 },
          label: "Image",
          prompt: "Hello",
        },
        {
          id: "text-1",
          type: "text",
          text: "x".repeat(4_000),
          textLength: 4_001,
          truncated: true,
        },
      ],
      edges: [],
    });
    expect(JSON.stringify(result)).not.toMatch(/private|hidden|data:image/);
    expect(from).toHaveBeenCalledOnce();
  });

  it("rejects missing context before creating a database client", async () => {
    const createUserClient = vi.fn();
    const tool = createInspectCanvasTool({ createUserClient });
    expect(await tool.invoke({})).toMatchObject({ error: expect.any(String) });
    expect(createUserClient).not.toHaveBeenCalled();
  });

  it("summarizes nodes from an unavailable add-on without rejecting the canvas", async () => {
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      maybeSingle: vi.fn(async () => ({
        data: {
          name: "Demo",
          version: 1,
          content: {
            format: "loomic-workflow",
            version: 1,
            nodes: [
              {
                id: "orphan",
                type: "missing-addon-node",
                position: { x: 0, y: 0 },
                data: { label: "Unavailable", pluginField: "private" },
              },
            ],
            edges: [],
            viewport: { x: 0, y: 0, zoom: 1 },
          },
        },
        error: null,
      })),
    };
    const result = await runInspectCanvas(
      { from: vi.fn(() => query) } as never,
      "canvas-1",
    );

    expect(result).toMatchObject({
      nodeCount: 1,
      nodes: [
        { id: "orphan", type: "missing-addon-node", label: "Unavailable" },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("pluginField");
  });
});
