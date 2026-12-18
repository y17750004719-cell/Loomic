import { describe, expect, it } from "vitest";
import {
  ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL,
  ZHENZHEN_NB3_LAYER_MODEL,
  calculateZhenzhenImageSize,
  getZhenzhenImageCapabilities,
  resolveZhenzhenImageOptions,
} from "../../../addons/zhenzhen/image-options.js";

describe("ZHENZHEN image contracts", () => {
  it("publishes identical Nano Banana 3 layer controls except for seed", () => {
    const standard = getZhenzhenImageCapabilities(ZHENZHEN_NB3_LAYER_MODEL);
    const lowprice = getZhenzhenImageCapabilities(
      ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL,
    );
    const options = standard.imageCapabilities.layerDecompositionOptions;
    expect(options).toEqual({
      maxPromptLength: 10_000,
      numLayersRange: [3, 6],
      defaultNumLayers: 4,
      supportsNamedLayers: true,
      maxLayerDescriptionLength: 500,
      resolutions: ["1k", "2k", "4k"],
      defaultResolution: "2k",
      aspectRatios: [
        "auto",
        "1:1",
        "1:4",
        "1:8",
        "2:3",
        "3:2",
        "3:4",
        "4:1",
        "4:3",
        "4:5",
        "5:4",
        "8:1",
        "9:16",
        "16:9",
        "21:9",
      ],
      defaultAspectRatio: "auto",
      supportsSeed: true,
    });
    expect(lowprice).toEqual({
      ...standard,
      imageCapabilities: {
        ...standard.imageCapabilities,
        layerDecompositionOptions: { ...options, supportsSeed: false },
      },
    });
  });

  it.each([
    ["3", undefined],
    ["3-lowprice", "aspect-ratio-auto"],
  ])(
    "publishes the Nano Banana %s capability and preview table",
    (variant, auto) => {
      const model = `ZHENZHEN/z-image:zhenzhen-image-nb-${variant}`;
      const { imageCapabilities } = getZhenzhenImageCapabilities(model);
      expect(imageCapabilities).toMatchObject({
        resolutions: ["1k", "2k", "4k", "8k"],
        defaultResolution: "1k",
        aspectRatios: [
          "1:1",
          "1:4",
          "1:8",
          "2:3",
          "3:2",
          "3:4",
          "4:1",
          "4:3",
          "4:5",
          "5:4",
          "8:1",
          "9:16",
          "16:9",
          "21:9",
        ],
        inputModes: ["text-to-image", "image-to-image"],
        maxInputImages: 14,
        maxOutputs: 1,
        outputFormats: [],
        qualities: [],
      });
      expect(imageCapabilities.providerAspectRatio).toBe(auto);
      expect(resolveZhenzhenImageOptions({ model })).toMatchObject({
        resolution: "1k",
        aspectRatio: "1:1",
      });
      expect(calculateZhenzhenImageSize({ model, aspectRatio: "4:5" })).toEqual(
        {
          width: 895,
          height: 1120,
        },
      );
      for (const [resolution, width, height] of [
        ["1k", 352, 2816],
        ["2k", 704, 5632],
        ["4k", 1408, 11264],
        ["8k", 2816, 22528],
      ] as const) {
        expect(
          calculateZhenzhenImageSize({ model, resolution, aspectRatio: "1:8" }),
        ).toEqual({ width, height });
        expect(
          calculateZhenzhenImageSize({ model, resolution, aspectRatio: "8:1" }),
        ).toEqual({ width: height, height: width });
      }
    },
  );

  it("uses its documented model catalog instead of inferring capabilities from image 2.6", () => {
    expect(
      getZhenzhenImageCapabilities(
        "ZHENZHEN/z-image:ZHENZHEN-IMAGE-G-V2.6-SUNBURST",
      ).imageCapabilities,
    ).toMatchObject({
      outputFormats: expect.arrayContaining(["gif"]),
      gif: expect.any(Object),
      complexityLevels: ["low", "medium", "high"],
    });
    expect(
      getZhenzhenImageCapabilities("zhenzhen-image-g-v2.6-lowprice")
        .imageCapabilities,
    ).toMatchObject({
      outputFormats: expect.arrayContaining(["gif"]),
      gif: expect.any(Object),
    });
    expect(
      getZhenzhenImageCapabilities("zhenzhen-image-g-v2.6-lowprice")
        .imageCapabilities.complexityLevels,
    ).toBeUndefined();
    expect(
      getZhenzhenImageCapabilities("zhenzhen-image-g-v2.5-flare")
        .imageCapabilities,
    ).toMatchObject({ outputFormats: ["png", "jpg", "webp"] });
    for (const model of [
      "gpt-image-2.6-flare",
      "zhenzhen-image-nb-2.1",
      "image2.6-custom",
      "zhenzhen-image-g-v2.60-sunburst",
    ])
      expect(
        getZhenzhenImageCapabilities(model).imageCapabilities.outputFormats,
      ).toEqual([]);
  });

  it.each([
    "2.1",
    "2.1-lowprice",
    "2",
    "2-lite",
    "pro",
    "pro-lowprice",
    "flash",
  ])(
    "publishes objective image input support for Nano Banana %s",
    (variant) => {
      const { imageCapabilities } = getZhenzhenImageCapabilities(
        `zhenzhen-image-nb-${variant}`,
      );
      expect(imageCapabilities.aspectRatios).toBeDefined();
      expect(imageCapabilities.aspectRatios).not.toContain("1:8");
      expect(imageCapabilities.resolutions).not.toContain("8k");
      expect(imageCapabilities.inputModes).toContain("image-to-image");
      expect(imageCapabilities.maxInputImages).toBeGreaterThanOrEqual(2);
    },
  );

  it.each([
    ["v2.6-flare", true, true, true],
    ["v2.6-sunburst", true, true, true],
    ["v2.6-lowprice", false, true, false],
    ["v2.5-flare", false, true, true],
    ["v2.5-sunburst", false, true, true],
    ["v2.5-lowprice", false, false, false],
  ])(
    "declares mask and custom size protocol capabilities for GPT Image %s",
    (variant, supportsEditMask, supportsExactSize, supportsCustomSize) => {
      const { imageCapabilities } = getZhenzhenImageCapabilities(
        `zhenzhen-image-g-${variant}`,
      );
      expect(imageCapabilities.supportsEditMask).toBe(
        supportsEditMask || undefined,
      );
      expect(imageCapabilities.supportsCustomSize).toBe(
        supportsCustomSize || undefined,
      );
      if (supportsExactSize) expect(imageCapabilities.customSize).toBeDefined();
      else expect(imageCapabilities.customSize).toBeUndefined();
    },
  );

  it("owns pixel calculation and preserves explicit native pixels", () => {
    expect(
      calculateZhenzhenImageSize({ aspectRatio: "16:9", resolution: "1k" }),
    ).toEqual({ width: 1280, height: 720 });
    expect(
      calculateZhenzhenImageSize({ aspectRatio: "1:1", resolution: "4k" }),
    ).toEqual({ width: 2880, height: 2880 });
    expect(
      calculateZhenzhenImageSize({ aspectRatio: "1:1", resolution: "8k" }),
    ).toEqual({ width: 8192, height: 8192 });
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
