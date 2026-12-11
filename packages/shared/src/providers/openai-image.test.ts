import { describe, expect, it } from "vitest";
import type { ImageThinkingLevel } from "../image-generation.js";
import {
  calculateGeminiImageSize,
  getGeminiImageCapabilities,
  isGeminiNanoBanana3,
} from "./gemini.js";
import { getNanoBananaCapabilities } from "./nano-image.js";
import {
  calculateOpenAIImageSize,
  getOpenAIImageCapabilities,
  resolveOpenAIImageOptions,
} from "./openai-image.js";

describe("Nano Banana 3 image contracts", () => {
  it.each([
    "nano-banana-3",
    "relay/images: GEMINI-NANO-BANANA-3 ",
    "models/nano-banana-3-preview",
    "nano-banana-3-latest",
    "nano-banana-3-2026-12-10",
    "nano-banana-3-20261210",
    "relay/images:models/nano-banana-3-20261210_4k",
    "nano-banana-3_8k-20261210",
    "gemini-nano-banana-3-1k",
    "gemini-nano-banana-3-2k",
    "gemini-nano-banana-3-4k",
    "gemini-nano-banana-3-8k",
    "comfyui/conn-ae58d28a:gemini-nano-banana-3-8k",
    "nano-banana-3-2k",
    "nano-banana-3-preview-4k",
    "nano-banana-3-4k-preview",
    "nano-banana-3_1k",
    "nano-banana-3-latest_2k",
    "nano-banana-3_2k-latest",
    "nano-banana-3-2026-12-10_4k",
    "nano-banana-3_8k-2026-12-10",
  ])("recognizes %s on both relay formats", (model) => {
    expect(isGeminiNanoBanana3(model)).toBe(true);
    const gemini = getGeminiImageCapabilities(model);
    expect(gemini).toMatchObject({
      resolutions: ["1k", "2k", "4k", "8k", "auto"],
      defaultResolution: "1k",
      supportsImageSize: true,
      maxInputImages: 14,
      thinkingLevels: ["minimal", "medium", "high"],
      defaultThinkingLevel: "medium",
    });
    expect(Object.values(gemini.ratios)).toHaveLength(14);
    expect(getOpenAIImageCapabilities(model)).toMatchObject({
      supportsOutputFormat: true,
      supportsSvgOutput: true,
      supportsQuality: false,
      qualities: [],
      imageCapabilities: {
        outputFormats: ["png", "svg"],
        backgrounds: ["auto", "opaque", "transparent"],
        transparentBackground: true,
        svg: {
          modes: ["text-to-image", "image-to-image"],
          reasoningEfforts: [],
        },
        nativeUpscale: true,
        qualities: [],
        resolutions: gemini.resolutions,
        defaultResolution: "auto",
        thinkingLevels: ["minimal", "medium", "high"],
        defaultThinkingLevel: "medium",
        requestFields: [
          "aspect_ratio",
          "image_size",
          "thinking_level",
          "background",
          "task",
        ],
        aspectRatios: Object.values(gemini.ratios),
        inputModes: ["text-to-image", "image-to-image"],
        maxInputImages: 14,
        maxOutputs: 1,
      },
    });
    expect(resolveOpenAIImageOptions({ model })).not.toHaveProperty("quality");
    expect(() => resolveOpenAIImageOptions({ model, quality: "high" })).toThrow(
      "quality",
    );
  });

  it("preserves manually selected framing and explicit thinking with automatic resolution", () => {
    const model = "gemini-nano-banana-3-8k";
    expect(resolveOpenAIImageOptions({ model })).not.toHaveProperty(
      "thinkingLevel",
    );
    expect(
      resolveOpenAIImageOptions({
        model,
        resolution: "auto",
        aspectRatio: "16:9",
        thinkingLevel: "high",
      }),
    ).toMatchObject({
      resolution: "auto",
      aspectRatio: "16:9",
      thinkingLevel: "high",
    });
  });

  it.each([
    [{ task: "upscale", background: "auto" }, "background"],
    [{ outputFormat: "svg", background: "transparent" }, "transparent"],
    [{ thinkingLevel: "low" as ImageThinkingLevel }, "thinkingLevel"],
  ] as const)("rejects incompatible Nano 3 options %j", (options, error) => {
    expect(() =>
      resolveOpenAIImageOptions({ model: "nano-banana-3", ...options }),
    ).toThrow(error);
  });

  it.each([
    "nano-banana-2",
    "nano-banana-2.1",
    "nano-banana-pro",
    "nano-banana-3-pro",
    "gemini-3-pro-image",
    "gemini-3.1-flash-image",
    "gemini-2.5-flash-image",
    "nano-banana-3.1",
    "nano-banana-30",
    "nano-banana-3-preview-extra",
    "nano-banana-3-2k-4k",
    "nano-banana-3-16k",
    "nano-banana-3-preview-2k-latest",
    "nano-banana-3-2k-preview_4k",
    "not-nano-banana-3",
    "models/not_nano-banana-3-20261210",
  ])("keeps %s outside the Nano Banana 3 profile", (model) => {
    expect(isGeminiNanoBanana3(model)).toBe(false);
    expect(getGeminiImageCapabilities(model).resolutions).not.toContain("8k");
    const openai = getOpenAIImageCapabilities(model);
    expect(openai.resolutions).not.toContain("8k");
    expect(openai.qualities).toEqual(["auto", "low", "medium", "high"]);
    if (model === "nano-banana-2.1" || model === "nano-banana-pro")
      expect(openai.resolutions).toEqual(["1k", "2k", "4k", "auto"]);
  });

  it("keeps the ZHENZHEN NB3 identifier outside both generic NB3 profiles", () => {
    const model = "zhenzhen-image-nb-3";
    expect(isGeminiNanoBanana3(model)).toBe(false);
    expect(getGeminiImageCapabilities(model).resolutions).not.toContain("8k");
    expect(getOpenAIImageCapabilities(model).resolutions).not.toContain("8k");
    expect(getNanoBananaCapabilities(model)).toBeUndefined();
  });

  const tiers = [
    [0, "1k"],
    [1, "2k"],
    [2, "4k"],
    [3, "8k"],
  ] as const;
  const sizes = [
    ["1:1", "1024x1024", "2048x2048", "4096x4096", "8192x8192"],
    ["1:4", "512x2048", "1024x4096", "2048x8192", "4096x16384"],
    ["1:8", "352x2816", "704x5632", "1408x11264", "2816x22528"],
    ["2:3", "832x1248", "1664x2496", "3328x4992", "6656x9984"],
    ["3:2", "1248x832", "2496x1664", "4992x3328", "9984x6656"],
    ["3:4", "864x1152", "1752x2336", "3504x4672", "7008x9344"],
    ["4:1", "2048x512", "4096x1024", "8192x2048", "16384x4096"],
    ["4:3", "1152x864", "2336x1752", "4672x3504", "9344x7008"],
    ["4:5", "895x1120", "1817x2272", "3634x4544", "7268x9088"],
    ["5:4", "1120x895", "2272x1817", "4544x3634", "9088x7268"],
    ["8:1", "2816x352", "5632x704", "11264x1408", "22528x2816"],
    ["9:16", "756x1344", "1530x2720", "3060x5440", "6120x10880"],
    ["16:9", "1344x756", "2720x1530", "5440x3060", "10880x6120"],
    ["21:9", "1493x640", "3061x1312", "6122x2624", "12244x5248"],
  ] as const;
  it.each(
    sizes.flatMap(([aspectRatio, ...dimensions]) =>
      tiers.map(
        ([index, resolution]) =>
          [aspectRatio, resolution, dimensions[index]] as const,
      ),
    ),
  )(
    "uses the exact %s %s preview dimensions",
    (aspectRatio, resolution, dimensions) => {
      const [width, height] = dimensions.split("x").map(Number);
      const input = { model: "nano-banana-3", aspectRatio, resolution };
      expect(calculateGeminiImageSize(input)).toEqual({ width, height });
      expect(calculateOpenAIImageSize(input)).toEqual({
        width,
        height,
        size: resolution.toUpperCase(),
      });
    },
  );

  it.each(["auto", undefined])(
    "uses 1K preview dimensions and lowercase auto for %s",
    (resolution) => {
      const aspectRatio = "1:8";
      const input = { model: "nano-banana-3", aspectRatio, resolution };
      expect(calculateGeminiImageSize(input)).toEqual({
        width: 352,
        height: 2816,
      });
      expect(calculateOpenAIImageSize(input)).toEqual({
        width: 352,
        height: 2816,
        size: "auto",
      });
    },
  );
});

describe("OpenAI image contracts", () => {
  it("trims the native Nano model name in routed IDs", () => {
    expect(
      getNanoBananaCapabilities("relay/images:  NANO-BANANA-2.1 "),
    ).toMatchObject({ resolutions: ["1k", "2k", "4k", "auto"] });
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
    "relay/images:nano-banana-2.1",
    "relay/images:nano-banana-2",
    "gemini-3-pro-image-preview",
    "provider/google:gemini-2.5-flash-image",
  ])("declares Nano ratio routing for OpenAI model %s", (model) => {
    const capabilities = getOpenAIImageCapabilities(model);
    expect(capabilities).toMatchObject({
      supportsAspectRatio: true,
      supportsOutputFormat: false,
      supportsSvgOutput: false,
    });
    expect(capabilities.imageCapabilities).toMatchObject({
      outputFormats: [],
      qualities: ["auto", "low", "medium", "high"],
      ...(model === "nano-banana-pro" || model.endsWith("nano-banana-2.1")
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
    expect(capabilities.imageCapabilities.nativeUpscale).toBeUndefined();
    expect(capabilities.imageCapabilities.thinkingLevels).toBeUndefined();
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
