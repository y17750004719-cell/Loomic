import { describe, expect, it } from "vitest";
import {
  normalizeLegacyImageJobOptions,
  normalizeLegacyImageOutputOptions,
} from "./image-options.js";
import { getOpenAIImageCapabilities } from "./openai-image.js";

describe("OpenAI image contracts", () => {
  it("moves old canvas fields into the OpenAI scope without changing the input or other data", () => {
    const value = {
      prompt: "A cat",
      outputFormat: "webp",
      background: "transparent",
      outputCompression: 0,
      referenceImages: ["reference"],
      providerOptions: { openai: { outputCompression: 80 } },
    };
    expect(normalizeLegacyImageOutputOptions(value)).toEqual({
      prompt: "A cat",
      outputFormat: "webp",
      background: "transparent",
      outputCompression: 0,
      referenceImages: ["reference"],
    });
    expect(value.background).toBe("transparent");
    expect(value.outputCompression).toBe(0);
  });

  it("reads queued snake_case parameters and older internal GIF settings", () => {
    expect(
      normalizeLegacyImageJobOptions({
        output_format: "gif",
        frame_count: 6,
        frame_duration_ms: 150,
        complexity: "low",
      }),
    ).toEqual({
      output_format: "gif",
      frame_count: 6,
      frame_duration_ms: 150,
      complexity: "low",
    });
    expect(
      normalizeLegacyImageOutputOptions({
        outputFormat: "gif",
        gifOptions: { frameCount: 6 },
      }),
    ).toEqual({
      outputFormat: "gif",
      frameCount: 6,
    });
    expect(
      normalizeLegacyImageJobOptions({
        output_format: "gif",
        provider_options: {
          openai: { frame_count: 6, frame_duration_ms: 200 },
        },
      }),
    ).toEqual({
      output_format: "gif",
      frame_count: 6,
      frame_duration_ms: 200,
    });
  });

  it("does not silently discard unknown legacy GIF fields", () => {
    const value = {
      outputFormat: "gif",
      gifOptions: { frameCount: 6, foo: 1 },
    };
    expect(normalizeLegacyImageOutputOptions(value)).toEqual(value);
  });

  it.each([
    null,
    [],
    "invalid",
    { background: "transparent", providerOptions: 1 },
    { frameCount: 6, providerOptions: { openai: [] } },
  ])("preserves invalid inputs for boundary validation: %j", (value) => {
    expect(normalizeLegacyImageOutputOptions(value)).toEqual(value);
  });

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
      resolutions: ["auto"],
      requestFields: ["aspect_ratio", "quality"],
      inputModes: ["text-to-image", "image-to-image"],
      maxOutputs: 1,
    });
    expect(capabilities.supportsQuality).toBe(true);
    expect(capabilities.imageCapabilities).not.toHaveProperty("maxInputImages");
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
