import { describe, expect, it } from "vitest";
import {
  calculateImageSizeForModel,
  getImageParameterChoices,
  normalizeImageOutputOptionsForModel,
  resolveImageOptionsForModel,
} from "../src/providers/image-options";

describe("provider-owned image settings", () => {
  const model = {
    id: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst",
    model: "zhenzhen-image-g-v2.6-sunburst",
    provider: "ZHENZHEN/z-image",
    displayName: "Sunburst",
    description: "ZHENZHEN Sunburst",
    optionsProvider: "zhenzhen",
    supportsOutputFormat: true,
    supportsGifAnimation: true,
  };
  it("clears incompatible static settings for GIF while preserving ZHENZHEN quality and long frame timing", () => {
    expect(
      normalizeImageOutputOptionsForModel(model, {
        outputFormat: "gif",
        providerOptions: {
          zhenzhen: {
            quality: "max",
            complexity: "low",
            outputCompression: 50,
            frameDurationMs: 3000,
          },
        },
      }),
    ).toEqual({
      outputFormat: "gif",
      quality: "max",
      frameDurationMs: 3000,
    });
  });

  it("uses vendor defaults, choices and dimensions without broadening custom providers", () => {
    const nano = "ZHENZHEN/z-image:zhenzhen-image-nb-2";
    expect(getImageParameterChoices(nano).resolutions).toContain("0.5k");
    expect(getImageParameterChoices("custom:image").resolutions).not.toContain(
      "0.5k",
    );
    expect(
      resolveImageOptionsForModel({
        model: model.id,
        quality: "max",
        ratio: "5:4",
      }),
    ).toMatchObject({ quality: "max", aspectRatio: "5:4" });
    expect(
      calculateImageSizeForModel({
        model: model.id,
        providerOptions: { zhenzhen: { size: "1600x1200" } },
      }),
    ).toEqual({ width: 1600, height: 1200 });
    expect(() =>
      resolveImageOptionsForModel({ model: "custom:image", quality: "max" }),
    ).toThrow();
    expect(
      normalizeImageOutputOptionsForModel(
        { ...model, model: "zhenzhen-image-nb-2" },
        { providerOptions: { zhenzhen: { size: "8:1", quality: "max" } } },
      ),
    ).toEqual({
      quality: "max",
      providerOptions: { zhenzhen: { size: "8:1" } },
    });
  });
  it("migrates common fields and keeps provider-only settings scoped", () => {
    const options = {
      outputFormat: "png" as const,
      providerOptions: { zhenzhen: { quality: "max", complexity: "medium" } },
    };
    expect(
      normalizeImageOutputOptionsForModel(
        {
          ...model,
          id: "custom:gpt-image-2.6-flare",
          model: "gpt-image-2.6-flare",
          optionsProvider: "openai",
        },
        options,
      ),
    ).toEqual({ outputFormat: "png", quality: "max", complexity: "medium" });
    expect(
      normalizeImageOutputOptionsForModel(
        {
          ...model,
          model: "zhenzhen-image-nb-2.1",
          supportsOutputFormat: false,
          supportsGifAnimation: false,
        },
        options,
      ),
    ).toEqual({ quality: "max" });
  });
  it("migrates saved OpenAI namespace fields through the add-on before normalization", () => {
    expect(
      normalizeImageOutputOptionsForModel(model, {
        outputFormat: "png",
        providerOptions: { openai: { quality: "max", size: "1600x1200" } },
      }),
    ).toEqual({
      outputFormat: "png",
      quality: "max",
      providerOptions: { zhenzhen: { size: "1600x1200" } },
    });
  });
});
