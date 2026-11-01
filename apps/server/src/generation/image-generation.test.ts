import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";

import { generateImage } from "./image-generation.js";
import { clearProviders, registerImageProvider } from "./providers/registry.js";
import type { ImageGenerateParams } from "./types.js";

afterEach(() => {
  clearProviders();
  vi.unstubAllGlobals();
});

describe("generateImage resolution", () => {
  it.each([
    [undefined, undefined, 2048, 1152],
    ["high", "high", 4096, 4096],
    ["low", "low", 1024, 1024],
    ["medium", "medium", 1024, 768],
  ] as const)(
    "passes %s quality and returns the native image dimensions",
    async (quality, expectedQuality, width, height) => {
      const buffer = await sharp({
        create: { width, height, channels: 3, background: "white" },
      })
        .png()
        .toBuffer();
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(new Uint8Array(buffer), {
          headers: { "content-type": "image/png" },
        }),
      );
      vi.stubGlobal("fetch", fetchMock);
      const generate = vi.fn(async (_params: ImageGenerateParams) => ({
        url: "https://cdn.example/image.png",
        mimeType: "image/png",
        width: 1,
        height: 1,
      }));
      registerImageProvider({ name: "test", models: [], generate });

      const result = await generateImage("test", {
        model: "test-model",
        prompt: "A cat",
        ...(quality ? { quality } : {}),
      });

      expect(generate).toHaveBeenCalledWith(
        expect.objectContaining(
          expectedQuality
            ? { quality: expectedQuality }
            : { model: "test-model" },
        ),
      );
      expect(result).toMatchObject({ width, height });
      expect(result.url).toBe(
        `data:image/png;base64,${buffer.toString("base64")}`,
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it("reads inline images without a network request or changing their bytes", async () => {
    const buffer = await sharp({
      create: { width: 2752, height: 1536, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    const url = `data:image/png;base64,${buffer.toString("base64")}`;
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    registerImageProvider({
      name: "test",
      models: [],
      generate: async () => ({
        url,
        mimeType: "image/png",
        width: 2048,
        height: 1152,
      }),
    });

    const result = await generateImage("test", {
      model: "test-model",
      prompt: "A cat",
    });

    expect(result).toEqual({
      url,
      mimeType: "image/png",
      width: 2752,
      height: 1536,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a provider response that is not a valid image", async () => {
    registerImageProvider({
      name: "test",
      models: [],
      generate: async () => ({
        url: "data:image/png;base64,aW1hZ2U=",
        mimeType: "image/png",
        width: 2048,
        height: 2048,
      }),
    });

    await expect(
      generateImage("test", { model: "test-model", prompt: "A cat" }),
    ).rejects.toThrow();
  });
});
