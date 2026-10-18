import { describe, expect, it, vi } from "vitest";

import {
  insertImageElement,
  insertVideoElement,
} from "./canvas-element-writer.js";

const canvasId = "canvas-1";

function clientFor({
  content = { elements: [], appState: {} },
  download = new Uint8Array([1, 2, 3]),
  downloadError = null,
  readError = null,
  writeError = null,
}: {
  content?: Record<string, unknown>;
  download?: Uint8Array;
  downloadError?: { message: string } | null;
  readError?: { message: string } | null;
  writeError?: { message: string } | null;
} = {}) {
  const updates: unknown[] = [];
  const query: Record<string, unknown> = {};
  query.select = vi.fn(() => query);
  query.eq = vi.fn(() => query);
  query.single = vi.fn(async () => ({ data: { content }, error: readError }));
  query.update = vi.fn((value: unknown) => {
    updates.push(value);
    return query;
  });
  // Supabase updates are awaited after the final eq() call.
  // biome-ignore lint/suspicious/noThenProperty: Supabase queries are PromiseLike.
  query.then = (
    resolve: (value: { error: { message: string } | null }) => unknown,
  ) => Promise.resolve({ error: writeError }).then(resolve);
  const client = {
    from: vi.fn((table: string) => {
      if (table !== "canvases") throw new Error(`unexpected table ${table}`);
      return query;
    }),
    storage: {
      from: vi.fn(() => ({
        download: vi.fn(async () => ({
          data: download ? new Blob([download], { type: "image/png" }) : null,
          error: downloadError,
        })),
      })),
    },
    updates,
  };
  return client as never;
}

describe("canvas element writer", () => {
  it("inserts an image with a data URL centered on an empty canvas", async () => {
    const client = clientFor();
    const result = await insertImageElement(client, {
      canvasId,
      height: 1200,
      mimeType: "image/png",
      objectPath: "workspace/image.png",
      title: "Generated",
      width: 1200,
    });

    expect(result.elementId).toMatch(/[a-z0-9]{10,20}/);
    const updated = (
      client as {
        updates: Array<{
          content: {
            elements: unknown[];
            files: Record<string, { dataURL: string }>;
          };
        }>;
      }
    ).updates[0];
    if (!updated) throw new Error("canvas update was not recorded");
    expect(updated.content.elements).toHaveLength(1);
    const file = Object.values(updated.content.files)[0];
    if (!file) throw new Error("canvas file was not recorded");
    expect(file.dataURL).toBe("data:image/png;base64,AQID");
  });

  it("places new image and video elements after visible content", async () => {
    const content = {
      appState: {},
      elements: [
        { height: 100, isDeleted: true, width: 100, x: 100, y: 100 },
        { height: 200, isDeleted: false, width: 300, x: 10, y: 20 },
      ],
    };
    const imageClient = clientFor({ content });
    await insertImageElement(imageClient, {
      canvasId,
      height: 100,
      mimeType: "image/jpeg",
      objectPath: "image.jpg",
      width: 100,
    });
    const image = (
      imageClient as {
        updates: Array<{
          content: { elements: Array<{ x: number; y: number }> };
        }>;
      }
    ).updates[0];
    if (!image) throw new Error("image update was not recorded");
    expect(image.content.elements.at(-1)).toMatchObject({ x: 350, y: 70 });

    const videoClient = clientFor({ content });
    await insertVideoElement(videoClient, {
      canvasId,
      durationSeconds: 4,
      height: 1600,
      mimeType: "video/mp4",
      prompt: "sunrise",
      signedUrl: "https://cdn.example/video.mp4",
      title: "Video",
      width: 1600,
    });
    const video = (
      videoClient as {
        updates: Array<{
          content: { elements: Array<Record<string, unknown>> };
        }>;
      }
    ).updates[0];
    if (!video) throw new Error("video update was not recorded");
    expect(video.content.elements.at(-1)).toMatchObject({
      height: 800,
      link: "https://cdn.example/video.mp4",
      type: "embeddable",
      width: 800,
      x: 350,
    });
  });

  it("reports Storage, canvas lookup, and write failures", async () => {
    await expect(
      insertImageElement(
        clientFor({ downloadError: { message: "storage down" } }),
        {
          canvasId,
          height: 1,
          mimeType: "image/png",
          objectPath: "missing.png",
          width: 1,
        },
      ),
    ).rejects.toThrow("storage down");

    await expect(
      insertVideoElement(
        clientFor({ readError: { message: "canvas missing" } }),
        {
          canvasId,
          height: 100,
          mimeType: "video/mp4",
          signedUrl: "https://cdn.example/video.mp4",
          width: 100,
        },
      ),
    ).rejects.toThrow("Canvas not found");

    await expect(
      insertVideoElement(
        clientFor({ writeError: { message: "write failed" } }),
        {
          canvasId,
          height: 100,
          mimeType: "video/mp4",
          signedUrl: "https://cdn.example/video.mp4",
          width: 100,
        },
      ),
    ).rejects.toThrow("write failed");
  });
});
