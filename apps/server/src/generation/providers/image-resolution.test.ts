import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ImageResolution } from "../types.js";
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
  resolution?: ImageResolution;
  ratio: import("../types.js").ImageRatio;
  aspectRatio: string;
  width: number;
  height: number;
  imageSize: string;
  googleDimensions?: { width: number; height: number };
}> = [
  {
    ratio: "square",
    aspectRatio: "1:1",
    width: 2048,
    height: 2048,
    imageSize: "2K",
  },
  {
    resolution: "1k",
    ratio: "square",
    aspectRatio: "1:1",
    width: 1024,
    height: 1024,
    imageSize: "1K",
  },
  {
    resolution: "2k",
    ratio: "wide",
    aspectRatio: "16:9",
    width: 2048,
    height: 1152,
    imageSize: "2K",
    googleDimensions: { width: 2752, height: 1536 },
  },
  {
    resolution: "4k",
    ratio: "square",
    aspectRatio: "1:1",
    width: 4096,
    height: 4096,
    imageSize: "4K",
  },
  {
    resolution: "4k",
    ratio: "wide",
    aspectRatio: "16:9",
    width: 3840,
    height: 2160,
    imageSize: "4K",
    googleDimensions: { width: 5504, height: 3072 },
  },
];

describe.each(["google-official", "google-vertex"])(
  "%s image resolution",
  (name) => {
    it.each(resolutionCases)(
      "maps $resolution $aspectRatio to $imageSize",
      async ({
        resolution,
        ratio,
        aspectRatio,
        width,
        height,
        imageSize,
        googleDimensions,
      }) => {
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
          ratio,
          ...(resolution ? { resolution } : {}),
        });

        expect(generateContent).toHaveBeenCalledWith(
          expect.objectContaining({
            config: expect.objectContaining({
              imageConfig: { aspectRatio, imageSize },
            }),
          }),
        );
        expect(result).toMatchObject(
          name === "google-official" && googleDimensions
            ? googleDimensions
            : { width, height },
        );
      },
    );
  },
);

describe("Volces image resolution", () => {
  it.each(resolutionCases)(
    "maps $resolution $aspectRatio to $width x $height",
    async ({ resolution, ratio, width, height }) => {
      fetchMock.mockResolvedValue(
        Response.json({ data: [{ url: "https://cdn.example/image.png" }] }),
      );
      const result = await new VolcesImageProvider("test-key").generate({
        model: "seedream",
        prompt: "A cat",
        ratio,
        ...(resolution ? { resolution } : {}),
      });

      const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
      expect(body.size).toBe(`${width}x${height}`);
      expect(result).toMatchObject({ width, height });
    },
  );
});

describe("Replicate image resolution", () => {
  it("submits once and reads the prediction by ID without waiting on POST", async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ id: "pred-1", status: "processing" }),
      )
      .mockResolvedValueOnce(
        Response.json({
          id: "pred-1",
          status: "succeeded",
          output: ["https://cdn.example/image.png"],
        }),
      );
    const provider = new ReplicateImageProvider("test-key");

    const submitted = await provider.createPrediction({
      model: "google/nano-banana-pro",
      prompt: "A cat",
    });
    const completed = await provider.getPrediction(submitted.id);

    expect(submitted).toMatchObject({ id: "pred-1", status: "processing" });
    expect(completed).toMatchObject({
      id: "pred-1",
      status: "succeeded",
      output: ["https://cdn.example/image.png"],
    });
    expect(fetchMock.mock.calls[0]?.[1]?.headers).not.toHaveProperty("Prefer");
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      "https://api.replicate.com/v1/predictions/pred-1",
    );
  });

  it("preserves an explicit 1K resolution", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        id: "prediction-1",
        status: "succeeded",
        output: "https://cdn.example/image.png",
      }),
    );
    await new ReplicateImageProvider("test-key").generate({
      model: "google/nano-banana-pro",
      prompt: "A cat",
      resolution: "1k",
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
    "defaults %s to 2K without an explicit resolution",
    async (model, expected) => {
      fetchMock.mockResolvedValue(
        Response.json({
          id: "prediction-1",
          status: "succeeded",
          output: ["https://cdn.example/image.png"],
        }),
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
      Response.json({
        id: "prediction-1",
        status: "succeeded",
        output: "https://cdn.example/image.png",
      }),
    );
    await new ReplicateImageProvider("test-key").generate({
      model,
      prompt: "A cat",
      resolution: "4k",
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
      Response.json({
        id: "prediction-1",
        status: "succeeded",
        output: "https://cdn.example/image.png",
      }),
    );
    await new ReplicateImageProvider("test-key").generate({
      model,
      prompt: "A cat",
    });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.input).toEqual({ prompt: "A cat", ...expected });
  });
});
