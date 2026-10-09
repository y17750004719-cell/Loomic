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
  });
});

describe("generate_image schema", () => {
  it("does not expose canvas placement controls", () => {
    const tool = createImageGenerateTool({ availableModels: [] });
    const shape = (tool.schema as { shape: Record<string, unknown> }).shape;

    expect(shape).not.toHaveProperty("placementX");
    expect(shape).not.toHaveProperty("placementY");
    expect(shape).not.toHaveProperty("placementWidth");
    expect(shape).not.toHaveProperty("placementHeight");
  });
});
