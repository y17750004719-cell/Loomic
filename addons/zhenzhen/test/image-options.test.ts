import { describe, expect, it } from "vitest";
import {
  calculateZhenzhenImageSize,
  getZhenzhenImageCapabilities,
  resolveZhenzhenImageOptions,
} from "../image-options.js";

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
      calculateZhenzhenImageSize({ aspectRatio: "16:9", resolution: "1k" }),
    ).toEqual({ width: 1280, height: 720 });
    expect(
      calculateZhenzhenImageSize({ aspectRatio: "1:1", resolution: "4k" }),
    ).toEqual({ width: 2880, height: 2880 });
    expect(
      calculateZhenzhenImageSize({
        resolution: "auto",
        size: "1600x1200",
      }),
    ).toEqual({ width: 1600, height: 1200 });
    expect(
      calculateZhenzhenImageSize({
        aspectRatio: "16:9",
      }),
    ).toEqual({ width: 2048, height: 1152 });
    expect(
      resolveZhenzhenImageOptions({ quality: "max", aspectRatio: "5:4" }),
    ).toMatchObject({ quality: "max", aspectRatio: "5:4", resolution: "2k" });
  });
});
