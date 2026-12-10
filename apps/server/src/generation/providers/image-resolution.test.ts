import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  fromImageJobPayload,
  prepareCanonicalImageRequest,
  toImageJobPayload,
} from "../image-request-service.js";
import type { ImageGenerateParams, ImageResolution } from "../types.js";
import { GoogleImageProvider } from "./google-image.js";
import { GoogleVertexImageProvider } from "./google-vertex-image.js";
import { registerImageProvider } from "./registry.js";
import { ReplicateImageProvider } from "./replicate-image.js";
import { VolcesImageProvider } from "./volces-image.js";

const { generateContent, createInteraction } = vi.hoisted(() => ({
  generateContent: vi.fn(),
  createInteraction: vi.fn(),
}));
vi.mock("@google/genai", () => ({
  ThinkingLevel: { MINIMAL: "MINIMAL", MEDIUM: "MEDIUM", HIGH: "HIGH" },
  GoogleGenAI: class {
    models = { generateContent };
    interactions = { create: createInteraction };
  },
}));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  generateContent.mockReset();
  createInteraction.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const resolutionCases: Array<{
  resolution?: ImageResolution;
  aspectRatio: string;
  width: number;
  height: number;
  imageSize: string;
  googleDimensions?: { width: number; height: number };
}> = [
  {
    aspectRatio: "1:1",
    width: 2048,
    height: 2048,
    imageSize: "2K",
  },
  {
    resolution: "1k",
    aspectRatio: "1:1",
    width: 1024,
    height: 1024,
    imageSize: "1K",
  },
  {
    resolution: "2k",
    aspectRatio: "16:9",
    width: 2048,
    height: 1152,
    imageSize: "2K",
    googleDimensions: { width: 2752, height: 1536 },
  },
  {
    resolution: "4k",
    aspectRatio: "1:1",
    width: 4096,
    height: 4096,
    imageSize: "4K",
  },
  {
    resolution: "4k",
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
        createInteraction.mockResolvedValue({
          steps: [
            {
              type: "model_output",
              content: [
                { type: "image", data: "aW1hZ2U=", mime_type: "image/png" },
              ],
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
          ...(resolution ? { resolution } : {}),
        });

        if (name === "google-official") {
          expect(createInteraction).toHaveBeenCalledWith(
            expect.objectContaining({
              response_format: {
                type: "image",
                aspect_ratio: aspectRatio,
                image_size: imageSize,
              },
            }),
            { headers: { "Api-Revision": "2026-05-20" } },
          );
        } else {
          expect(generateContent).toHaveBeenCalledWith(
            expect.objectContaining({
              config: expect.objectContaining({
                imageConfig: { aspectRatio, imageSize },
              }),
            }),
          );
        }
        expect(result).toMatchObject(googleDimensions ?? { width, height });
      },
    );
  },
);

describe("Volces image resolution", () => {
  it.each(resolutionCases)(
    "maps $resolution $aspectRatio to $width x $height",
    async ({ resolution, aspectRatio, width, height }) => {
      fetchMock.mockResolvedValue(
        Response.json({ data: [{ url: "https://cdn.example/image.png" }] }),
      );
      const result = await new VolcesImageProvider("test-key").generate({
        model: "seedream",
        prompt: "A cat",
        aspectRatio,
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
    ["recraft-ai/recraft-v3", { aspect_ratio: "1:1" }],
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

it.each<[string, Partial<ImageGenerateParams>]>([
  ["bytedance/seedream-5-lite", { resolution: "4k" }],
  ["google/imagen-4", { resolution: "4k" }],
  ["google/imagen-4", { inputImages: ["https://cdn.test/ref.png"] }],
  ["black-forest-labs/flux-kontext-pro", { outputFormat: "webp" }],
  ["recraft-ai/recraft-v3", { size: "1024x1024" }],
  ["bytedance/seedream-4.5", { outputFormat: "png" }],
])(
  "rejects unsupported Replicate options for %s before submitting",
  async (model, options) => {
    await expect(
      new ReplicateImageProvider("key").createPrediction({
        model,
        prompt: "A cat",
        ...options,
      }),
    ).rejects.toThrow(/does not support|accepts at most/);
    expect(fetchMock).not.toHaveBeenCalled();
  },
);

it("passes queued Replicate GPT edit options through to the native prediction", async () => {
  fetchMock.mockResolvedValue(
    Response.json({ id: "prediction-1", status: "starting" }),
  );
  const provider = new ReplicateImageProvider("key");
  registerImageProvider(provider);
  const prepared = prepareCanonicalImageRequest({
    model: "openai/gpt-image-1.5",
    prompt: "Edit",
    output_format: "jpg",
    background: "opaque",
    moderation: "low",
    output_compression: 0,
    input_fidelity: "high",
    input_images: [
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGM4AQAAygDJmcpdfgAAAABJRU5ErkJggg==",
    ],
  });
  await provider.createPrediction(
    fromImageJobPayload(toImageJobPayload(prepared)).params,
  );
  expect(
    JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).input,
  ).toMatchObject({
    output_format: "jpeg",
    background: "opaque",
    moderation: "low",
    output_compression: 0,
    input_fidelity: "high",
  });
});

it("validates Vertex and Volces parameters before calling upstream", async () => {
  const vertex = new GoogleVertexImageProvider({
    project: "test",
    location: "global",
  });
  const input = {
    model: "google-vertex/gemini-3.1-flash-image-preview",
    prompt: "A cat",
  };
  await expect(
    vertex.generate({ ...input, aspectRatio: "20:19" }),
  ).rejects.toThrow("aspectRatio");
  await expect(vertex.generate({ ...input, quality: "high" })).rejects.toThrow(
    "quality",
  );
  await expect(
    vertex.generate({ ...input, thinkingLevel: "medium" }),
  ).rejects.toThrow("thinkingLevel");
  await expect(
    new VolcesImageProvider("key").generate({
      model: "ep-configured",
      prompt: "A cat",
      outputFormat: "webp",
    }),
  ).rejects.toThrow("outputFormat");
  expect(generateContent).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
  generateContent.mockResolvedValue({
    candidates: [
      { content: { parts: [{ inlineData: { data: "aW1hZ2U=" } }] } },
    ],
  });
  await vertex.generate({
    ...input,
    aspectRatio: "1:4",
    resolution: "0.5k",
    thinkingLevel: "high",
  });
  expect(generateContent).toHaveBeenCalledWith(
    expect.objectContaining({
      config: expect.objectContaining({
        imageConfig: { aspectRatio: "1:4", imageSize: "512" },
        thinkingConfig: { thinkingLevel: "HIGH" },
      }),
    }),
  );
});

it("omits Vertex aspect ratio in provider framing mode and keeps the resolution", async () => {
  const vertex = new GoogleVertexImageProvider({
    project: "test",
    location: "global",
  });
  generateContent.mockResolvedValue({
    candidates: [
      { content: { parts: [{ inlineData: { data: "aW1hZ2U=" } }] } },
    ],
  });
  await vertex.generate({
    model: "google-vertex/gemini-3.1-flash-image-preview",
    prompt: "A cat",
    aspectRatioMode: "provider",
    resolution: "2k",
    thinkingLevel: "high",
  });
  expect(generateContent).toHaveBeenCalledWith(
    expect.objectContaining({
      config: expect.objectContaining({
        imageConfig: { imageSize: "2K" },
        thinkingConfig: { thinkingLevel: "HIGH" },
      }),
    }),
  );
});
