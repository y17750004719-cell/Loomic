import { describe, expect, it } from "vitest";
import {
  normalizeLegacyImageJobOptions,
  normalizeLegacyImageOutputOptions,
} from "./image-options.js";
import {
  calculateZhenzhenImageSize,
  getZhenzhenImageCapabilities,
  resolveZhenzhenImageOptions,
} from "./zhenzhen-image.js";

describe("ZHENZHEN image contracts", () => {
  it("uses its documented model catalog instead of inferring capabilities from image 2.6", () => {
    expect(
      getZhenzhenImageCapabilities(
        "ZHENZHEN/z-image:ZHENZHEN-IMAGE-G-V2.6-SUNBURST",
      ),
    ).toMatchObject({ supportsGifAnimation: true, supportsComplexity: true });
    expect(
      getZhenzhenImageCapabilities("zhenzhen-image-g-v2.6-lowprice"),
    ).toMatchObject({ supportsGifAnimation: true, supportsComplexity: false });
    expect(
      getZhenzhenImageCapabilities("zhenzhen-image-g-v2.5-flare"),
    ).toMatchObject({
      supportsOutputFormat: true,
      supportsGifAnimation: false,
    });
    for (const model of [
      "gpt-image-2.6-flare",
      "zhenzhen-image-nb-2.1",
      "image2.6-custom",
      "zhenzhen-image-g-v2.60-sunburst",
    ])
      expect(getZhenzhenImageCapabilities(model).supportsOutputFormat).toBe(
        false,
      );
  });

  it("owns pixel calculation and preserves explicit native pixels", () => {
    expect(
      calculateZhenzhenImageSize({ ratio: "wide", resolution: "1k" }),
    ).toEqual({ width: 1280, height: 720 });
    expect(
      calculateZhenzhenImageSize({ ratio: "square", resolution: "4k" }),
    ).toEqual({ width: 2880, height: 2880 });
    expect(
      calculateZhenzhenImageSize({
        resolution: "auto",
        providerOptions: { zhenzhen: { size: "1600x1200" } },
      }),
    ).toEqual({ width: 1600, height: 1200 });
    expect(
      calculateZhenzhenImageSize({
        providerOptions: { zhenzhen: { size: "16:9" } },
      }),
    ).toEqual({ width: 2048, height: 1152 });
    expect(
      resolveZhenzhenImageOptions({ quality: "max", ratio: "5:4" }),
    ).toMatchObject({ quality: "max", aspectRatio: "5:4", resolution: "2k" });
  });
  it("migrates old canvas and queued job settings without mutating or changing custom connections", () => {
    const model = "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare";
    const source = {
      model,
      frameCount: 6,
      providerOptions: {
        openai: { background: "opaque" },
        zhenzhen: { quality: "max" },
      },
    };
    expect(normalizeLegacyImageOutputOptions(source)).toEqual({
      model,
      providerOptions: {
        zhenzhen: { frameCount: 6, background: "opaque", quality: "max" },
      },
    });
    expect(source).toHaveProperty("frameCount", 6);
    expect(source.providerOptions).toHaveProperty("openai");
    expect(
      normalizeLegacyImageJobOptions({
        model,
        frame_duration_ms: 300,
        provider_options: { openai: { frameCount: 6 } },
      }),
    ).toEqual({
      model,
      provider_options: { zhenzhen: { frameCount: 6, frameDurationMs: 300 } },
    });
    expect(
      normalizeLegacyImageOutputOptions({
        ...source,
        model: "custom/image:zhenzhen-image-g-v2.6-flare",
      }),
    ).toHaveProperty("providerOptions.openai");
  });

  it("leaves malformed legacy provider settings for validation", () => {
    const value = {
      model: "ZHENZHEN/z-image:test",
      providerOptions: { openai: [], zhenzhen: { frameCount: 6 } },
    };
    expect(normalizeLegacyImageOutputOptions(value)).toEqual(value);
  });
});
