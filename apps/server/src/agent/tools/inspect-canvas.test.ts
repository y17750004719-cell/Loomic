import { describe, expect, it, vi } from "vitest";
import { createInspectCanvasTool, runInspectCanvas } from "./inspect-canvas.js";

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
            elements: [
              {
                id: "text-1",
                type: "text",
                text: "Hello",
                x: 10,
                private: "hidden",
              },
            ],
            files: { secret: "data:image/png;base64,AAA" },
          },
        },
        error: null,
      })),
    };
    const from = vi.fn(() => query);
    const result = await runInspectCanvas({ from } as never, "canvas-1");
    expect(query.eq).toHaveBeenCalledWith("id", "canvas-1");
    expect(result).toEqual({
      name: "Demo",
      version: 3,
      elementCount: 1,
      elements: [{ id: "text-1", type: "text", text: "Hello", x: 10 }],
    });
    expect(from).toHaveBeenCalledOnce();
  });

  it("rejects missing context before creating a database client", async () => {
    const createUserClient = vi.fn();
    const tool = createInspectCanvasTool({ createUserClient });
    expect(await tool.invoke({})).toMatchObject({ error: expect.any(String) });
    expect(createUserClient).not.toHaveBeenCalled();
  });
});
