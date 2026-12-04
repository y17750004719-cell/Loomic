import { describe, expect, it } from "vitest";
import {
  calculateOpenAIImageSize,
  getOpenAIImageCapabilities,
  resolveOpenAIImageOptions,
} from "./openai-image.js";

describe("OpenAI image contracts", () => {
  it("keeps capability decisions with the model family, including routed relay model IDs", () => {
    expect(
      getOpenAIImageCapabilities("relay/images:gpt-image-2.6-flare"),
    ).toMatchObject({
      supportsOutputFormat: true,
      supportsGifAnimation: true,
      supportsComplexity: true,
    });
    expect(getOpenAIImageCapabilities("gpt-image-1.5")).toMatchObject({
      supportsOutputFormat: true,
      supportsGifAnimation: false,
      supportsComplexity: false,
    });
    expect(
      getOpenAIImageCapabilities("gemini-3-pro-image-preview"),
    ).toMatchObject({
      supportsOutputFormat: false,
      supportsGifAnimation: false,
      supportsComplexity: false,
    });
  });

  it("declares Seedream 5.5 output support without quality support across aliases", () => {
    for (const model of ["seedream-v5.5", "relay/images:DOUBAO-SEEDREAM-5-5"]) {
      expect(getOpenAIImageCapabilities(model)).toMatchObject({
        supportsOutputFormat: true,
        supportsQuality: false,
        qualities: [],
        imageCapabilities: { qualities: [], maxInputImages: 10 },
      });
    }
  });

  it("accepts provider aspect-ratio mode as a literal OpenAI options input", () => {
    const input = {
      model: "seedream-v5.5",
      prompt: "A landscape",
      resolution: "1.5k",
      aspectRatioMode: "provider",
    } as const;
    expect(resolveOpenAIImageOptions(input)).toMatchObject({
      resolution: "1.5k",
    });
    expect(calculateOpenAIImageSize(input)).toMatchObject({ size: "1.5K" });
  });

  it.each([
    ["gpt-image-2.5-flare", true, true],
    ["gpt-image-2.6-sunburst-2026-11-14", true, true],
    ["gpt-image-2", false, true],
    ["gpt-image-1.5", false, false],
    ["gpt-image-2.5", false, false],
    ["zhenzhen-image-g-v2.6-flare", false, false],
  ])(
    "declares objective size and mask capabilities for %s",
    (model, mask, custom) => {
      const caps = getOpenAIImageCapabilities(model).imageCapabilities;
      expect(caps.supportsEditMask).toBe(mask || undefined);
      if (custom) expect(caps.customSize).toBeDefined();
      else expect(caps.customSize).toBeUndefined();
      if (!custom)
        expect(caps.exactSizes).toEqual([
          "1024x1024",
          "1536x1024",
          "1024x1536",
        ]);
    },
  );

  it.each([
    "nano-banana",
    "nano-banana-pro",
    "relay/images:nano-banana-2",
    "gemini-3-pro-image-preview",
    "provider/google:gemini-2.5-flash-image",
  ])("declares Nano ratio routing for OpenAI model %s", (model) => {
    const capabilities = getOpenAIImageCapabilities(model);
    expect(capabilities.supportsAspectRatio).toBe(true);
    expect(capabilities.imageCapabilities).toMatchObject({
      outputFormats: [],
      qualities: ["auto", "low", "medium", "high"],
      ...(model === "nano-banana-pro"
        ? {
            resolutions: ["1k", "2k", "4k", "auto"],
            defaultResolution: "auto",
            requestFields: ["aspect_ratio", "quality", "image_size"],
          }
        : {
            resolutions: ["auto"],
            requestFields: ["aspect_ratio", "quality"],
          }),
      inputModes: ["text-to-image", "image-to-image"],
      maxInputImages: 14,
      maxOutputs: 1,
    });
    expect(capabilities.supportsQuality).toBe(true);
    expect(capabilities.imageCapabilities.aspectRatios?.length).toBeGreaterThan(
      0,
    );
  });

  it.each([
    "gpt-image-2.6-sunburst",
    "gpt-image-2.6-flare",
    "gpt-image-2.6-flare-2026-11-14",
    "zhenzhen-image-g-v2.6-sunburst",
    "zhenzhen-image-g-v2.6-flare",
    "zhenzhen-image-g-v2.6-lowprice",
    "relay/images:ZHENZHEN-IMAGE-G-V2.6-FLARE",
  ])("recognizes GIF support for verified profile %s", (model) => {
    expect(getOpenAIImageCapabilities(model)).toMatchObject({
      supportsOutputFormat: true,
      supportsGifAnimation: true,
    });
  });

  it.each([
    "gpt-image-2.6",
    "gpt-image-2.6-lowprice",
    "image2.6-custom",
    "foo-image-2.6-flare",
    "gpt-image-retired",
    "zhenzhen-image-g-v2.60-flare",
    "zhenzhen-image-g-v2.61-flare",
    "zhenzhen-image-g-v12.6-flare",
    "zhenzhen-image-g-v2.6.1-flare",
    "zhenzhen-image-g-v2.5-flare",
    "zhenzhen-g-v2.6-flare",
    "image-provider/images:chat-v2.6",
  ])(
    "does not infer image output support from unverified model %s",
    (model) => {
      expect(getOpenAIImageCapabilities(model)).toMatchObject({
        supportsOutputFormat: false,
        supportsGifAnimation: false,
      });
    },
  );
});
