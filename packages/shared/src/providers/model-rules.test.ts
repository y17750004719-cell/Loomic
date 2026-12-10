import { describe, expect, it } from "vitest";
import {
  calculateGeminiImageSize,
  getGeminiImageCapabilities,
  getGeminiThinkingConfig,
  resolveGeminiImageOptions,
} from "./gemini.js";
import { classifyConnectionModel, modelRulesSchema } from "./model-rules.js";
import {
  calculateOpenAIImageSize,
  resolveOpenAIImageOptions,
} from "./openai-image.js";

describe("official model rules", () => {
  it("keeps extended quality in the OpenAI model family", () => {
    expect(
      resolveOpenAIImageOptions({
        model: "relay:zhenzhen-image-g-v2.6-lowprice",
        quality: "max",
      }).quality,
    ).toBe("max");
    expect(() =>
      resolveOpenAIImageOptions({ model: "gpt-image-1.5", quality: "max" }),
    ).toThrow();
    expect(
      resolveOpenAIImageOptions({ model: "gpt-image-1.5" }).resolution,
    ).toBe("1k");
  });
  it("uses OpenAI quality values for Nano models without enabling size fields", () => {
    expect(
      resolveOpenAIImageOptions({ model: "nano-banana", quality: "low" }),
    ).toMatchObject({ quality: "low", resolution: "auto" });
    expect(() =>
      resolveOpenAIImageOptions({ model: "nano-banana", quality: "max" }),
    ).toThrow();
    expect(() =>
      calculateOpenAIImageSize({
        model: "nano-banana",
        size: "1024x1024",
      }),
    ).toThrow("aspect_ratio, not size");
  });
  it("preserves exact requested sizes and checks model-specific bounds", () => {
    expect(
      calculateOpenAIImageSize({
        model: "gpt-image-1.5",
        resolution: "2k",
        size: "1536x1024",
      }),
    ).toEqual({ width: 1536, height: 1024, size: "1536x1024" });
    expect(
      calculateOpenAIImageSize({
        model: "gpt-image-2.6-flare",
        outputFormat: "gif",
        resolution: "4k",
      }),
    ).toEqual({ width: 4096, height: 4096, size: "4096x4096" });
    expect(
      calculateOpenAIImageSize({
        model: "gpt-image-2",
        size: "1536x864",
      }),
    ).toEqual({ width: 1536, height: 864, size: "1536x864" });
    expect(
      calculateOpenAIImageSize({ model: "gpt-image-2", resolution: "4k" }),
    ).toEqual({ width: 2880, height: 2880, size: "2880x2880" });
    for (const size of ["4096x4096", "512x512", "2048x512", "1025x1024"])
      expect(() =>
        calculateOpenAIImageSize({
          model: "gpt-image-2",
          size,
        }),
      ).toThrow();
    expect(() =>
      calculateOpenAIImageSize({ model: "gpt-image-1.5", aspectRatio: "16:9" }),
    ).toThrow();
  });
  it("uses Gemini model ratios and resolutions without rounding user intent", () => {
    expect(
      resolveGeminiImageOptions({
        model: "gemini-3.1-flash-image",
        aspectRatio: "1:8",
        resolution: "0.5k",
      }),
    ).toMatchObject({ aspectRatio: "1:8", resolution: "0.5k" });
    expect(
      calculateGeminiImageSize({
        model: "gemini-3.1-flash-image",
        aspectRatio: "1:8",
        resolution: "0.5k",
      }),
    ).toEqual({ width: 192, height: 1536 });
    expect(() =>
      resolveGeminiImageOptions({
        model: "gemini-3-pro-image",
        aspectRatio: "1:8",
      }),
    ).toThrow();
    expect(() =>
      resolveGeminiImageOptions({
        model: "gemini-3-pro-image",
        aspectRatio: "1.78",
      }),
    ).toThrow();
    expect(
      resolveGeminiImageOptions({ model: "gemini-2.5-flash-image" }).resolution,
    ).toBe("1k");
    expect(() =>
      resolveGeminiImageOptions({
        model: "gemini-2.5-flash-image",
        resolution: "2k",
      }),
    ).toThrow();
  });
  it("shares Gemini 3.1 Flash Image capabilities with the Nano Banana 2 name", () => {
    const stable = getGeminiImageCapabilities("gemini-3.1-flash-image");
    const preview = getGeminiImageCapabilities(
      "gemini-3.1-flash-image-preview",
    );
    expect(stable).toMatchObject({
      thinkingLevels: ["minimal", "high"],
      defaultThinkingLevel: "minimal",
    });
    expect(preview).toEqual(stable);
    expect(
      resolveGeminiImageOptions({ model: "gemini-3.1-flash-image" }),
    ).toMatchObject({ thinkingLevel: "minimal" });
    expect(
      resolveGeminiImageOptions({
        model: "gemini-3.1-flash-image-preview",
        thinkingLevel: "high",
      }),
    ).toMatchObject({ thinkingLevel: "high" });
    expect(() =>
      resolveGeminiImageOptions({
        model: "gemini-3.1-flash-image",
        thinkingLevel: "medium",
      }),
    ).toThrow("思考等级");
  });
  it.each(["nano-banana-pro", "gemini-3-pro-image-preview"])(
    "uses the native Pro Gemini resolution tiers for %s",
    (model) => {
      expect(getGeminiImageCapabilities(model)).toMatchObject({
        resolutions: ["1k", "2k", "4k", "auto"],
        supportsImageSize: true,
      });
      expect(resolveGeminiImageOptions({ model }).resolution).toBe("2k");
      expect(
        resolveGeminiImageOptions({ model, resolution: "auto" }).resolution,
      ).toBe("auto");
    },
  );
  it("resolves advanced Gemini model options only for Nano Banana 3", () => {
    const model = "nano-banana-3";
    expect(getGeminiImageCapabilities(model)).toMatchObject({
      supportsTransparentBackground: true,
      supportsSvgLayering: true,
      supportsNativeUpscale: true,
    });
    for (const options of [
      { background: "auto" },
      { background: "opaque", outputFormat: "svg" },
      { background: "transparent", outputFormat: "png" },
      { task: "upscale" },
    ] as const) {
      expect(resolveGeminiImageOptions({ model, ...options })).toMatchObject(
        options,
      );
      expect(() =>
        resolveGeminiImageOptions({
          model: "gemini-nano-banana-2.1",
          ...options,
        }),
      ).toThrow();
    }
    expect(() =>
      resolveGeminiImageOptions({
        model,
        outputFormat: "svg",
        background: "transparent",
      }),
    ).toThrow();
    expect(() =>
      resolveGeminiImageOptions({ model, outputFormat: "webp" }),
    ).toThrow();
    for (const background of ["auto", "opaque", "transparent"] as const)
      expect(() =>
        resolveGeminiImageOptions({ model, task: "upscale", background }),
      ).toThrow("upscale does not support a background");
  });

  it("uses Nano Banana 2.1 Gemini capabilities and defaults", () => {
    const model = "gemini-nano-banana-2.1";
    expect(getGeminiImageCapabilities(model)).toMatchObject({
      resolutions: ["1k", "2k", "4k", "auto"],
      defaultResolution: "1k",
      maxInputImages: 14,
      thinkingLevels: ["minimal", "medium", "high"],
      defaultThinkingLevel: "medium",
    });
    expect(resolveGeminiImageOptions({ model })).toMatchObject({
      resolution: "1k",
      thinkingLevel: "medium",
    });
    expect(
      resolveGeminiImageOptions({
        model,
        aspectRatio: "1:8",
        resolution: "1k",
      }),
    ).toMatchObject({ aspectRatio: "1:8", resolution: "1k" });
    expect(
      calculateGeminiImageSize({ model, aspectRatio: "1:8", resolution: "1k" }),
    ).toEqual({ width: 384, height: 3072 });
    expect(
      resolveGeminiImageOptions({
        model,
        aspectRatio: "1:8",
        resolution: "2k",
        thinkingLevel: "high",
      }),
    ).toMatchObject({ aspectRatio: "1:8", thinkingLevel: "high" });
    expect(
      resolveGeminiImageOptions({ model, resolution: "auto" }).resolution,
    ).toBe("auto");
  });
  it("omits unsupported thinking options and leaves newer model budgets to their native defaults", () => {
    expect(getGeminiThinkingConfig("gemini-2.0-flash")).toBeUndefined();
    expect(getGeminiThinkingConfig("gemini-2.5-flash", false)).toBeUndefined();
    expect(getGeminiThinkingConfig("gemini-2.5-pro")).toEqual({
      includeThoughts: true,
      thinkingBudget: -1,
    });
    expect(getGeminiThinkingConfig("gemini-3.1-pro-preview")).toEqual({
      includeThoughts: true,
    });
  });
  it("accepts an optional explicit vision capability on the connection model", () => {
    expect(
      modelRulesSchema.parse({
        alias: { category: "chat", supportsVision: false },
        legacy: {},
      }),
    ).toEqual({
      alias: { category: "chat", supportsVision: false },
      legacy: {},
    });
  });
  it("lets a relay alias select official rules without replacing the request model", () => {
    const rules = modelRulesSchema.parse({
      "vendor-premium": { baseModel: "gpt-image-2.6-flare", category: "image" },
    });
    expect(classifyConnectionModel("vendor-premium", rules)).toBe("image");
    expect(
      classifyConnectionModel("video-named-chat", {
        "video-named-chat": { category: "chat" },
      }),
    ).toBe("chat");
    expect(
      modelRulesSchema.safeParse({ alias: { baseModel: "", secret: "value" } })
        .success,
    ).toBe(false);
  });
});
