import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ImageQuality } from "../types.js";
import { GoogleImageProvider } from "./google-image.js";
import { GoogleVertexImageProvider } from "./google-vertex-image.js";
import { ReplicateImageProvider } from "./replicate-image.js";
import { VolcesImageProvider } from "./volces-image.js";

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  generateContent.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const resolutionCases: Array<{
  quality?: ImageQuality;
  aspectRatio: string;
  width: number;
  height: number;
  imageSize: string;
}> = [
  { aspectRatio: "1:1", width: 2048, height: 2048, imageSize: "2K" },
  {
    quality: "standard",
    aspectRatio: "1:1",
    width: 1024,
    height: 1024,
    imageSize: "1K",
  },
  {
    quality: "hd",
    aspectRatio: "16:9",
    width: 2048,
    height: 1152,
    imageSize: "2K",
  },
  {
    quality: "ultra",
    aspectRatio: "1:1",
    width: 4096,
    height: 4096,
    imageSize: "4K",
  },
  {
    quality: "ultra",
    aspectRatio: "16:9",
    width: 4096,
    height: 2304,
    imageSize: "4K",
  },
];

describe.each(["google-official", "google-vertex"])(
  "%s image resolution",
  (name) => {
    it.each(resolutionCases)(
      "maps $quality $aspectRatio to $imageSize",
      async ({ quality, aspectRatio, width, height, imageSize }) => {
        vi.useFakeTimers();
        generateContent.mockResolvedValue({
          candidates: [
            {
              content: {
                parts: [
                  { inlineData: { data: "aW1hZ2U=", mimeType: "image/png" } },
                ],
              },
            },
          ],
        });
        const provider =
          name === "google-official"
            ? new GoogleImageProvider("test-key")
            : new GoogleVertexImageProvider({
                project: "test-project",
                location: "global",
              });

        const result = await provider.generate({
          model: `${name}/gemini-3-pro-image-preview`,
          prompt: "A cat",
          aspectRatio,
          ...(quality ? { quality } : {}),
        });

        expect(generateContent).toHaveBeenCalledWith(
          expect.objectContaining({
            config: expect.objectContaining({
              imageConfig: { aspectRatio, imageSize },
            }),
          }),
        );
        expect(result).toMatchObject({ width, height });
      },
    );
  },
);

describe("Volces image resolution", () => {
  it.each(resolutionCases)(
    "maps $quality $aspectRatio to $width x $height",
    async ({ quality, aspectRatio, width, height }) => {
      fetchMock.mockResolvedValue(
        Response.json({ data: [{ url: "https://cdn.example/image.png" }] }),
      );
      const result = await new VolcesImageProvider("test-key").generate({
        model: "seedream",
        prompt: "A cat",
        aspectRatio,
        ...(quality ? { quality } : {}),
      });

      const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
      expect(body.size).toBe(`${width}x${height}`);
      expect(result).toMatchObject({ width, height });
    },
  );
});

describe("Replicate image resolution", () => {
  it("preserves an explicit standard quality", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ output: "https://cdn.example/image.png" }),
    );
    await new ReplicateImageProvider("test-key").generate({
      model: "google/nano-banana-pro",
      prompt: "A cat",
      quality: "standard",
    });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.input.resolution).toBe("1K");
  });

  it.each([
    ["google/nano-banana-pro", { resolution: "2K" }],
    ["google/nano-banana-2", { resolution: "2K" }],
    ["google/imagen-4", { image_size: "2K" }],
    ["openai/gpt-image-1.5", { quality: "high" }],
    ["bytedance/seedream-5-lite", { size: "2K" }],
    ["bytedance/seedream-4.5", { size: "2K" }],
    ["bytedance/seedream-4", { size: "2K" }],
  ])(
    "defaults %s to hd without an explicit quality",
    async (model, expected) => {
      fetchMock.mockResolvedValue(
        Response.json({ output: ["https://cdn.example/image.png"] }),
      );
      await new ReplicateImageProvider("test-key").generate({
        model,
        prompt: "A cat",
      });

      const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
      expect(body.input).toMatchObject(expected);
    },
  );

  it.each([
    ["google/nano-banana-pro", { resolution: "4K" }],
    ["google/nano-banana-2", { resolution: "4K" }],
    ["bytedance/seedream-4.5", { size: "4K" }],
    ["bytedance/seedream-4", { size: "4K" }],
  ])("preserves the 4K option for %s", async (model, expected) => {
    fetchMock.mockResolvedValue(
      Response.json({ output: "https://cdn.example/image.png" }),
    );
    await new ReplicateImageProvider("test-key").generate({
      model,
      prompt: "A cat",
      quality: "ultra",
    });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.input).toMatchObject(expected);
  });

  it.each([
    ["black-forest-labs/flux-kontext-pro", { aspect_ratio: "1:1" }],
    ["black-forest-labs/flux-kontext-max", { aspect_ratio: "1:1" }],
    ["google/nano-banana", { aspect_ratio: "1:1" }],
    ["recraft-ai/recraft-v3", { size: "1024x1024" }],
  ])("preserves native output parameters for %s", async (model, expected) => {
    fetchMock.mockResolvedValue(
      Response.json({ output: "https://cdn.example/image.png" }),
    );
    await new ReplicateImageProvider("test-key").generate({
      model,
      prompt: "A cat",
    });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.input).toEqual({ prompt: "A cat", ...expected });
  });
});
