import { describe, expect, it, vi } from "vitest";
import type { LocalClient } from "../../database/user.js";

import {
  insertImageElement,
  insertVideoElement,
} from "./canvas-element-writer.js";

const canvasId = "canvas-1";

function clientFor({
  content = { elements: [], appState: {} },
  readError = null,
  writeError = null,
  conflict = false,
}: {
  content?: Record<string, unknown>;
  readError?: { message: string } | null;
  writeError?: { message: string } | null;
  conflict?: boolean;
} = {}) {
  const updates: Array<{ content: Record<string, unknown>; version: number }> =
    [];
  const row = { content, version: 1 };
  const client = {
    row,
    from: vi.fn((table: string) => {
      if (table !== "canvases") throw new Error(`unexpected table ${table}`);
      let update: (typeof updates)[number] | undefined;
      let expectedVersion: number | undefined;
      const query = {
        select: vi.fn(() => query),
        eq: vi.fn((key: string, value: unknown) => {
          if (key === "version") expectedVersion = value as number;
          return query;
        }),
        single: vi.fn(async () => ({
          data: structuredClone(row),
          error: readError,
        })),
        update: vi.fn((value: (typeof updates)[number]) => {
          update = value;
          updates.push(value);
          return query;
        }),
        maybeSingle: vi.fn(async () => {
          if (writeError) return { data: null, error: writeError };
          if (conflict || row.version !== expectedVersion)
            return { data: null, error: null };
          if (!update) throw new Error("missing update");
          Object.assign(row, update);
          return { data: { id: canvasId }, error: null };
        }),
      };
      return query;
    }),
    storage: {
      from: vi.fn(),
    },
    updates,
  };
  return client as unknown as typeof client & LocalClient;
}

describe("canvas element writer", () => {
  it("inserts a job only once across concurrent retries, including after deletion", async () => {
    const client = clientFor();
    const options = {
      canvasId,
      jobId: "job-1",
      assetId: "asset-1",
      objectPath: "workspace/job-1.png",
      width: 100,
      height: 100,
      mimeType: "image/png",
    };
    const results = await Promise.all(
      Array.from({ length: 10 }, () => insertImageElement(client, options)),
    );
    expect(new Set(results.map((result) => result.elementId)).size).toBe(1);
    const content = client.row.content as {
      elements: Array<Record<string, unknown>>;
      files: Record<string, unknown>;
    };
    expect(content.elements).toHaveLength(1);
    expect(Object.keys(content.files)).toHaveLength(1);
    expect(client.row.version).toBe(2);
    const element = content.elements[0];
    if (!element) throw new Error("Missing inserted image");
    element.isDeleted = true;
    await insertImageElement(client, options);
    expect(content.elements).toHaveLength(1);
    expect(content.elements[0]?.isDeleted).toBe(true);
    expect(client.row.version).toBe(2);
  });

  it.each([10, 50])(
    "preserves mixed media, files, and connections with %i concurrent inserts",
    async (count) => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const connections = [
        {
          id: "edge",
          fromElementId: "source",
          toElementId: "target",
          dataType: "image",
        },
      ];
      const client = clientFor({
        content: {
          elements: [
            {
              id: "source",
              type: "image",
              x: 0,
              y: 0,
              width: 100,
              height: 100,
            },
            {
              id: "target",
              type: "image",
              x: 200,
              y: 0,
              width: 100,
              height: 100,
            },
          ],
          files: {
            existing: { id: "existing", dataURL: "data:image/png;base64,AQID" },
          },
          appState: { zoom: 2 },
          connections,
          custom: { keep: true },
        },
      });
      const results = await Promise.all(
        Array.from({ length: count }, (_, index) =>
          index % 2
            ? insertImageElement(client, {
                canvasId,
                height: 100,
                width: 100,
                mimeType: "image/png",
                objectPath: `${index}.png`,
              })
            : insertVideoElement(client, {
                canvasId,
                height: 100,
                width: 100,
                mimeType: "video/mp4",
                signedUrl: `https://cdn.example/${index}.mp4`,
              }),
        ),
      );
      const content = client.row.content as {
        elements: Array<{ id: string; x: number }>;
        files: Record<string, unknown>;
        connections: unknown[];
        appState: unknown;
      };
      expect(content.elements).toHaveLength(count + 2);
      expect(new Set(results.map((result) => result.elementId)).size).toBe(
        count,
      );
      expect(new Set(content.elements.map((element) => element.x)).size).toBe(
        count + 2,
      );
      expect(Object.keys(content.files)).toHaveLength(count / 2 + 1);
      expect(content.files.existing).toEqual({
        id: "existing",
        dataURL: "data:image/png;base64,AQID",
      });
      expect(content.connections).toEqual(connections);
      expect(content.appState).toEqual({ zoom: 2 });
      expect(client.row.content).toMatchObject({ custom: { keep: true } });
      expect(client.row.version).toBe(count + 1);
      expect(client.updates.length).toBeGreaterThan(count);
      log.mockRestore();
    },
  );

  it("bounds retries for conflicts and does not retry other write errors", async () => {
    const opts = {
      canvasId,
      height: 100,
      width: 100,
      mimeType: "video/mp4",
      signedUrl: "https://cdn.example/video.mp4",
    };
    const conflicting = clientFor({ conflict: true });
    await expect(insertVideoElement(conflicting, opts)).rejects.toThrow(
      "too many retries",
    );
    expect(conflicting.updates).toHaveLength(50);
    expect(conflicting.row.version).toBe(1);
    const failed = clientFor({ writeError: { message: "offline" } });
    await expect(insertVideoElement(failed, opts)).rejects.toThrow("offline");
    expect(failed.updates).toHaveLength(1);
  });

  it("references an already stored image without downloading or embedding it", async () => {
    const client = clientFor();
    const result = await insertImageElement(client, {
      canvasId,
      height: 1200,
      mimeType: "image/png",
      objectPath: "workspace/image.png",
      assetId: "asset-1",
      title: "Generated",
      width: 1200,
    });

    expect(result.elementId).toMatch(/[a-z0-9]{10,20}/);
    const updated = client.updates[0] as
      | {
          content: {
            elements: unknown[];
            files: Record<string, { dataURL: string }>;
          };
        }
      | undefined;
    if (!updated) throw new Error("canvas update was not recorded");
    expect(updated.content.elements).toHaveLength(1);
    expect(updated.content.elements[0]).toMatchObject({
      customData: {
        connectionEnabled: true,
        inputPort: { type: "input", dataType: "image" },
        outputPort: { type: "output", dataType: "image" },
        assetId: "asset-1",
      },
    });
    const file = Object.values(updated.content.files)[0];
    if (!file) throw new Error("canvas file was not recorded");
    expect(file.dataURL).toBe("oss://project-assets/workspace/image.png");
    expect(client.storage.from).not.toHaveBeenCalled();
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
    const image = imageClient.updates[0] as
      | {
          content: { elements: Array<{ x: number; y: number }> };
        }
      | undefined;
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
    const video = videoClient.updates[0] as
      | {
          content: { elements: Array<Record<string, unknown>> };
        }
      | undefined;
    if (!video) throw new Error("video update was not recorded");
    expect(video.content.elements.at(-1)).toMatchObject({
      customData: {
        connectionEnabled: true,
        inputPort: { type: "input", dataType: "image" },
        outputPort: { type: "output", dataType: "video" },
      },
      height: 800,
      link: "https://cdn.example/video.mp4",
      type: "embeddable",
      width: 800,
      x: 350,
    });
  });

  it("reports canvas lookup and write failures", async () => {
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
