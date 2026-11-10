import { afterEach, describe, expect, it, vi } from "vitest";

import { generateImage } from "../../generation/image-generation.js";
import {
  clearProviders,
  registerImageProvider,
} from "../../generation/providers/registry.js";
import { createImageGenerateTool, runImageGenerate } from "./image-generate.js";

vi.mock("../../generation/image-generation.js", () => ({
  generateImage: vi.fn(),
}));

describe("runImageGenerate direct persistence", () => {
  afterEach(() => clearProviders());

  it("returns the persisted asset id together with the signed URL", async () => {
    registerImageProvider({
      name: "test-image",
      models: [
        {
          id: "test-image:model",
          displayName: "Test image",
          description: "Test image provider",
        },
      ],
      generate: vi.fn(),
    });
    vi.mocked(generateImage).mockResolvedValue({
      url: "https://provider.example/image.png",
      mimeType: "image/png",
      width: 1024,
      height: 768,
    });

    const result = await runImageGenerate(
      {
        title: "Test image",
        prompt: "A test image",
        model: "test-image:model",
        outputFormat: "webp",
        providerOptions: {
          openai: {
            background: "transparent",
            outputCompression: 80,
          },
        },
      },
      async () => ({
        url: "https://signed.example/image.png?token=test",
        assetId: "asset-123",
      }),
    );

    expect(result).toMatchObject({
      assetId: "asset-123",
      imageUrl: "https://signed.example/image.png?token=test",
      mimeType: "image/png",
      width: 1024,
      height: 768,
    });
    expect(generateImage).toHaveBeenCalledWith(
      "test-image",
      expect.objectContaining({
        quality: "high",
        outputFormat: "webp",
        providerOptions: {
          openai: {
            background: "transparent",
            outputCompression: 80,
          },
        },
      }),
    );
  });
});

describe("generate_image schema", () => {
  it("accepts vendor-owned root options through the Agent schema", async () => {
    const model = {
      id: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare",
      provider: "ZHENZHEN/z-image",
      displayName: "Flare",
      description: "editing",
    };
    const submit = vi.fn(async () => ({ jobId: "job-native", pending: true }));
    const generate = createImageGenerateTool({
      availableModels: [model],
      submitImageJob: submit,
    });
    const references = Array(16).fill("https://cdn.test/ref.png");
    await generate.invoke({
      title: "Cat",
      prompt: "A cat",
      model: model.id,
      quality: "max",
      ratio: "5:4",
      inputImages: references,
      providerOptions: { zhenzhen: { size: "1600x1200" } },
    });
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        quality: "max",
        ratio: "5:4",
        inputImages: references,
        providerOptions: { zhenzhen: { size: "1600x1200" } },
      }),
    );
  });
  it("forwards ZHENZHEN-owned settings through Agent job submission", async () => {
    const submit = vi.fn(async () => ({ jobId: "job-1", pending: true }));
    const model = {
      id: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst",
      provider: "ZHENZHEN/z-image",
      displayName: "Sunburst",
      description: "ZHENZHEN",
      optionsProvider: "zhenzhen",
    };
    const tool = createImageGenerateTool({
      availableModels: [model],
      submitImageJob: submit,
    });
    await tool.invoke({
      title: "Cat",
      prompt: "A cat",
      model: model.id,
      providerOptions: {
        zhenzhen: { quality: "max", complexity: "low", moderation: "auto" },
      },
    });
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        providerOptions: {
          zhenzhen: { quality: "max", complexity: "low", moderation: "auto" },
        },
      }),
    );
  });
  it.each([undefined, "1k", "auto"] as const)(
    "uses the GIF default unless resolution=%s is supplied",
    async (resolution) => {
      const submit = vi.fn(async () => ({ jobId: "job-1", pending: true }));
      const model = {
        id: "relay:gpt-image-2.6-flare",
        provider: "relay",
        displayName: "Flare",
        description: "GIF model",
        supportsGifAnimation: true,
      };
      const tool = createImageGenerateTool({
        availableModels: [model],
        submitImageJob: submit,
      });
      await tool.invoke({
        title: "Loop",
        prompt: "A cat blinking",
        model: model.id,
        outputFormat: "gif",
        ...(resolution ? { resolution } : {}),
      });
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          resolution: resolution ?? "auto",
          quality: "high",
          outputFormat: "gif",
        }),
      );
    },
  );
  it("returns a background pending state without reporting a failure", async () => {
    const result = await runImageGenerate(
      {
        title: "Cat",
        prompt: "A cat",
        model: "image:model",
      },
      undefined,
      async () => ({ jobId: "job-1", pending: true }),
    );
    expect(result).toMatchObject({
      jobId: "job-1",
      jobType: "image_generation",
      jobPending: true,
    });
    expect(result.error).toBeUndefined();
    expect(result.imageUrl).toBeUndefined();
  });

  it.each([undefined, "auto", "low", "medium"] as const)(
    "defaults Agent jobs to high and preserves explicit %s quality",
    async (quality) => {
      const submit = vi.fn(async () => ({ jobId: "job-1" }));
      const tool = createImageGenerateTool({
        availableModels: [],
        submitImageJob: submit,
      });
      await tool.invoke({
        title: "Cat",
        prompt: "A cat",
        ...(quality ? { quality } : {}),
      });
      expect(submit).toHaveBeenCalledWith(
        expect.objectContaining({
          quality: quality ?? "high",
          resolution: "2k",
        }),
      );
    },
  );

  it("preserves new image options when submitting a background job", async () => {
    const submit = vi.fn(async () => ({
      jobId: "job-1",
      width: 1024,
      height: 1024,
    }));
    await runImageGenerate(
      {
        title: "Cat",
        prompt: "A cat",
        model: "image:model",
        ratio: "custom",
        customRatio: "1.5",
        resolution: "1k",
        quality: "high",
        outputFormat: "webp",
        providerOptions: {
          openai: {
            background: "transparent",
            outputCompression: 0,
            complexity: "low",
          },
        },
      },
      undefined,
      submit,
    );
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        ratio: "custom",
        customRatio: "1.5",
        resolution: "1k",
        quality: "high",
        outputFormat: "webp",
        providerOptions: {
          openai: {
            background: "transparent",
            outputCompression: 0,
            complexity: "low",
          },
        },
      }),
    );
  });

  it("does not expose canvas placement controls", () => {
    const tool = createImageGenerateTool({ availableModels: [] });
    const shape = (tool.schema as { shape: Record<string, unknown> }).shape;

    expect(shape).not.toHaveProperty("placementX");
    expect(shape).not.toHaveProperty("placementY");
    expect(shape).not.toHaveProperty("placementWidth");
    expect(shape).not.toHaveProperty("placementHeight");
  });
});
