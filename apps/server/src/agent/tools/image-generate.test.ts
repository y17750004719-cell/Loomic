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
      expect.objectContaining({ quality: "high" }),
    );
  });
});

describe("generate_image schema", () => {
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
        expect.objectContaining({ quality: quality ?? "high" }),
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
