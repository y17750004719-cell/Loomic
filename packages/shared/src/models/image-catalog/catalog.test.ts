import { readFile, readdir } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import {
  IMAGE_MODEL_CATALOG,
  type ImageModelCapabilities,
  type ImageModelProfile,
  calculateGeminiImageSize,
  calculateImageModelSize,
  calculateOpenAIImageSize,
  getOpenAIImageCapabilities,
  normalizeCatalogModelName,
  resolveGeminiWireSpec,
  resolveImageCapabilitiesForProtocol,
  resolveImageModelOptions,
  resolveImageModelProfile,
  resolveImageSizeStrategy,
  resolveOpenAIImageOptions,
  resolveOpenAIWireSpec,
} from "../../index.js";

function coreCapabilities({
  defaultResolution,
  requestFields,
  providerAspectRatio,
  ...core
}: ImageModelCapabilities) {
  return core;
}

function normalizeProfile(model: string) {
  return resolveImageModelProfile(model)?.id;
}

describe("image model catalog", () => {
  it.each([
    "nano-banana-3",
    "gemini-nano-banana-3-1k",
    "nano-banana-3-2k",
    "nano-banana-3-4k",
    "nano-banana-3-8k",
    "models/nano-banana-3-preview",
    "nano-banana-3-latest",
    "nano-banana-3-2026-12-10",
    "nano-banana-3-20261210",
    "relay/images:models/nano-banana-3-20261210_4k",
  ])("shares the Nano 3 profile, capabilities and table for %s", (model) => {
    const profile = IMAGE_MODEL_CATALOG.find(
      ({ id }) => id === "nano-banana-3",
    );
    expect(profile).toBeDefined();
    expect(resolveImageModelProfile(model)).toBe(profile);
    expect(resolveImageSizeStrategy(model, "openai")).toBe(
      profile?.sizeStrategy,
    );
    expect(resolveImageSizeStrategy(model, "gemini")).toBe(
      profile?.sizeStrategy,
    );
    const openai = resolveImageCapabilitiesForProtocol(model, "openai");
    const gemini = resolveImageCapabilitiesForProtocol(model, "gemini");
    expect(coreCapabilities(openai)).toEqual(coreCapabilities(gemini));
    expect(openai.aspectRatios).toBe(profile?.capabilities.aspectRatios);
    expect(gemini.outputFormats).toBe(profile?.capabilities.outputFormats);
    expect(openai).toMatchObject({
      defaultResolution: "auto",
      requestFields: [
        "aspect_ratio",
        "image_size",
        "thinking_level",
        "background",
        "task",
      ],
      providerAspectRatio: "aspect-ratio-auto",
    });
    expect(gemini).toMatchObject({
      defaultResolution: "1k",
      requestFields: [
        "aspectRatio",
        "imageSize",
        "thinkingLevel",
        "background",
        "task",
      ],
      providerAspectRatio: "omit",
    });
  });

  it("keeps relay-only Nano 3 controls off the official Google view", () => {
    const model = "nano-banana-3";
    const official = resolveImageCapabilitiesForProtocol(model, "gemini", {
      isOfficialGoogle: true,
    });
    expect(official).toMatchObject({
      outputFormats: ["png"],
      requestFields: ["aspectRatio", "imageSize", "thinkingLevel"],
      thinkingLevels: ["minimal", "medium", "high"],
    });
    for (const field of [
      "backgrounds",
      "transparentBackground",
      "svg",
      "nativeUpscale",
    ])
      expect(official).not.toHaveProperty(field);
    expect(() =>
      resolveImageModelOptions({ model, task: "upscale" }, "gemini", {
        isOfficialGoogle: true,
      }),
    ).toThrow("requested task");
    expect(
      resolveImageCapabilitiesForProtocol(model, "gemini").nativeUpscale,
    ).toBe(true);
    expect(resolveOpenAIWireSpec(model)).toMatchObject({
      svgMode: "task-svg-layering",
      upscaleMode: "task-upscale",
      thinkingLevelField: { casing: "upper" },
    });
    expect(() =>
      resolveImageModelOptions(
        { model, task: "upscale", outputFormat: "svg" },
        "openai",
      ),
    ).toThrow("raster");
  });

  it("reports unsupported Nano 3 aspect ratios with the protocol's model label", () => {
    const input = { model: "nano-banana-3", aspectRatio: "7:5" };
    expect(() => calculateImageModelSize(input, "openai")).toThrow(
      /^此模型不支持比例 7:5，支持：/,
    );
    expect(() => calculateImageModelSize(input, "gemini")).toThrow(
      /^此 Gemini 模型不支持比例 7:5，支持：/,
    );
  });

  it("omits cleared thinking capabilities from Gemini Nano 2.1 aliases", () => {
    const caps = resolveImageCapabilitiesForProtocol(
      "nano_banana_2.1",
      "gemini",
    );
    expect(Object.hasOwn(caps, "thinkingLevels")).toBe(false);
    expect(Object.hasOwn(caps, "defaultThinkingLevel")).toBe(false);
    expect(
      resolveImageCapabilitiesForProtocol("nano-banana-2.1", "gemini")
        .thinkingLevels,
    ).toBeDefined();
  });

  it.each([
    ["nano-banana-2.1", true, "1k", 14],
    ["nano-banana-2.1-preview", false, "1k", 14],
    ["nano-banana-pro", true, "2k", 10],
    ["gemini-3-pro-image-preview", false, "2k", 10],
    ["gemini-3.1-flash-image", false, "2k", 14],
    ["gemini-2.5-flash-image", false, "1k", 10],
    ["nano-banana-2", false, "2k", 10],
    ["nano-banana", false, "2k", 10],
  ] as const)(
    "keeps independent OpenAI wire rules and Gemini capability defaults for %s",
    (model, imageSize, defaultResolution, ratios) => {
      const openai = resolveImageCapabilitiesForProtocol(model, "openai");
      expect(openai).toMatchObject({
        outputFormats: [],
        qualities: ["auto", "low", "medium", "high"],
        resolutions: imageSize ? ["1k", "2k", "4k", "auto"] : ["auto"],
        requestFields: imageSize
          ? ["aspect_ratio", "quality", "image_size"]
          : ["aspect_ratio", "quality"],
      });
      expect(openai.defaultResolution).toBe(imageSize ? "auto" : undefined);
      expect(openai).not.toHaveProperty("thinkingLevels");
      expect(Boolean(resolveOpenAIWireSpec(model).imageSizeField)).toBe(
        imageSize,
      );
      expect(resolveImageSizeStrategy(model, "openai").kind).toBe(
        "standard-grid",
      );
      expect(resolveImageSizeStrategy(model, "gemini").kind).toBe(
        "scaled-ratio-table",
      );
      const gemini = resolveImageCapabilitiesForProtocol(model, "gemini");
      expect(gemini.aspectRatios).toHaveLength(ratios);
      expect(gemini.defaultResolution).toBe(defaultResolution);
      expect(gemini.outputFormats).toEqual(["png"]);
    },
  );

  it("retains legacy per-protocol size estimates and native API switches", () => {
    const input = {
      model: "nano-banana-pro",
      aspectRatio: "16:9",
      resolution: "2k",
    };
    expect(calculateImageModelSize(input, "openai")).toEqual({
      width: 2048,
      height: 1152,
      size: "2K",
    });
    expect(calculateImageModelSize(input, "gemini")).toEqual({
      width: 2752,
      height: 1536,
    });
    expect(
      resolveGeminiWireSpec("gemini-3-pro-image-preview")
        .officialInteractionsApi,
    ).toBe(true);
    expect(
      resolveGeminiWireSpec("nano-banana-pro").officialInteractionsApi,
    ).toBeUndefined();
    expect(
      resolveGeminiWireSpec("gemini-3.1-flash-image").imageSizeMap,
    ).toEqual({ "0.5k": "512" });
    expect(
      resolveGeminiWireSpec("gemini-2.5-flash-image").supportsImageSize,
    ).toBe(false);
    expect(
      calculateImageModelSize(
        { model: "relay: GEMINI-2.5-FLASH-IMAGE", aspectRatio: "16:9" },
        "gemini",
      ),
    ).toEqual({ width: 1344, height: 768 });
  });

  it("preserves historical facade behavior outside the catalog's verified capability views", () => {
    const mixedCaseFlash = {
      model: "GEMINI-2.5-FLASH-IMAGE",
      aspectRatio: "16:9",
    };
    expect(calculateGeminiImageSize(mixedCaseFlash)).toEqual({
      width: 1376,
      height: 768,
    });
    expect(calculateImageModelSize(mixedCaseFlash, "gemini")).toEqual({
      width: 1344,
      height: 768,
    });
    const unverifiedSuffix = "gpt-image-2.6-flare-unknown";
    expect(resolveImageModelProfile(unverifiedSuffix)).toBeUndefined();
    expect(
      resolveImageCapabilitiesForProtocol(unverifiedSuffix, "openai")
        .complexityLevels,
    ).toBeUndefined();
    expect(getOpenAIImageCapabilities(unverifiedSuffix)).toMatchObject({
      supportsComplexity: true,
      supportsOutputFormat: false,
    });
  });

  it("preserves legacy Seedream option handling while validating the new catalog entry point", () => {
    const input = {
      model: "seedream-v5.5",
      quality: "high",
      resolution: "1.5k",
      aspectRatioMode: "provider",
    } as const;
    expect(resolveOpenAIImageOptions(input)).toHaveProperty(
      "quality",
      undefined,
    );
    expect(calculateOpenAIImageSize(input)).toEqual({
      width: 1536,
      height: 1536,
      size: "1.5K",
    });
    expect(() => resolveImageModelOptions(input, "openai")).toThrow("quality");
  });

  it.each(["sunburst", "flare", "lowprice"])(
    "isolates the GPT 2.6 relay alias %s",
    (variant) => {
      const model = `zhenzhen-image-g-v2.6-${variant}`;
      expect(normalizeProfile(model)).toBe("gpt-image-2.6-relay-alias");
      const caps = resolveImageCapabilitiesForProtocol(model, "openai");
      expect(caps).toMatchObject({
        outputFormats: ["png", "jpg", "webp", "gif", "svg"],
        qualities: ["auto", "low", "medium", "high", "xhigh", "max"],
        backgrounds: ["auto", "opaque"],
        resolutions: ["1k", "auto"],
        exactSizes: ["1024x1024", "1536x1024", "1024x1536"],
      });
      for (const field of [
        "customSize",
        "supportsEditMask",
        "complexityLevels",
        "transparentBackground",
      ])
        expect(caps).not.toHaveProperty(field);
      expect(
        resolveImageCapabilitiesForProtocol("gpt-image-2.6-flare", "openai"),
      ).toMatchObject({
        supportsCustomSize: true,
        supportsEditMask: true,
        transparentBackground: true,
      });
      expect(
        IMAGE_MODEL_CATALOG.filter(({ family }) => family === "gpt-image"),
      ).toHaveLength(9);
    },
  );

  it.each([
    ["seedream-v5.5", "seedream-5.5", undefined],
    ["relay/images: SEEDREAM-5.5", "seedream-5.5", undefined],
    ["doubao-seedream-5-5", "seedream-5.5", "parameter"],
    ["dola-seedream-5-5-261028", "seedream-5.5", "parameter"],
    [
      "relay/images:seedream-v5.5/layer-decomposition",
      "seedream-layer-decomposition",
      "dedicated-model",
    ],
    ["seedream-5-0", undefined, undefined],
    ["zhenzhen-image-nb-3", undefined, undefined],
  ])(
    "normalizes and distinguishes %s from other profiles",
    (model, id, layerDecomposition) => {
      expect(normalizeProfile(model)).toBe(id);
      const caps = resolveImageCapabilitiesForProtocol(model, "openai");
      expect(caps.layerDecomposition).toBe(layerDecomposition);
      if (id?.startsWith("seedream")) {
        expect(caps.qualities).toEqual([]);
        expect(resolveOpenAIWireSpec(model)).toMatchObject({
          inputTransport: "generations-json",
          inputImageEncoding: "data-uri-array",
          providerAspectRatio: "size-auto-with-resolution",
        });
      }
    },
  );

  it("keeps the normalized path and the leaf independently", () => {
    const raw = "relay/images: SEEDREAM-v5.5/layer-decomposition ";
    expect(normalizeCatalogModelName(raw)).toEqual({
      raw,
      afterColon: "seedream-v5.5/layer-decomposition",
      leaf: "layer-decomposition",
    });
  });

  it("accepts a standalone declaration without registering a model or changing the engine", () => {
    const model = "flux-3.1-pro";
    const profile: ImageModelProfile = {
      id: "flux-3.1",
      family: "flux",
      defaultProtocol: "openai",
      match: ({ leaf }) => leaf === model,
      capabilities: {
        outputFormats: ["png", "jpg", "webp"],
        qualities: [],
        resolutions: ["2k", "auto"],
        defaultResolution: "2k",
        aspectRatios: ["1:1", "16:9"],
        requestFields: ["aspect_ratio", "image_size"],
        inputModes: ["text-to-image", "image-to-image"],
        maxInputImages: 4,
        maxOutputs: 1,
      },
      sizeStrategy: { kind: "standard-grid" },
      openaiWire: {
        framing: "aspect-ratio",
        providerAspectRatio: "aspect-ratio-auto",
        inputTransport: "edits-multipart",
        inputImageEncoding: "multipart-raster",
        imageSizeField: {
          name: "image_size",
          casing: "upper",
          omitOnAuto: true,
        },
      },
    };
    const context = { profile };
    const input = { model, aspectRatio: "16:9" };
    expect(resolveImageModelProfile(model)).toBeUndefined();
    expect(
      resolveImageCapabilitiesForProtocol(model, "openai", context),
    ).toEqual({
      ...profile.capabilities,
      providerAspectRatio: "aspect-ratio-auto",
    });
    expect(resolveImageModelOptions(input, "openai", context)).toMatchObject({
      aspectRatio: "16:9",
      resolution: "2k",
    });
    expect(calculateImageModelSize(input, "openai", context)).toEqual({
      width: 2048,
      height: 1152,
      size: "2K",
    });
    expect(() =>
      resolveImageModelOptions(
        { ...input, quality: "high" },
        "openai",
        context,
      ),
    ).toThrow("quality");
  });

  it("keeps catalog imports independent of provider facades and the shared barrel", async () => {
    const root = new URL("./", import.meta.url);
    const files = [
      ...(await readdir(root)).filter(
        (file) => file.endsWith(".ts") && !file.endsWith(".test.ts"),
      ),
      ...(await readdir(new URL("families/", root))).map(
        (file) => `families/${file}`,
      ),
    ];
    for (const file of files) {
      const source = await readFile(new URL(file, root), "utf8");
      expect(source, file).not.toMatch(
        /["'](?:\.\.\/)+(?:providers\/|index\.js)/,
      );
      expect(source, file).not.toMatch(/["']@loomic\/shared["']/);
    }
  });

  it.each(["facade", "catalog"])(
    "works when loading the %s first",
    async (entry) => {
      vi.resetModules();
      const facade = () => import("../../providers/openai-image.js");
      const catalog = () => import("./index.js");
      await (entry === "facade" ? facade() : catalog());
      const { getOpenAIImageCapabilities } = await facade();
      const { resolveImageModelProfile } = await catalog();
      expect(
        getOpenAIImageCapabilities("nano-banana-3").imageCapabilities
          .aspectRatios,
      ).toBe(
        resolveImageModelProfile("nano-banana-3")?.capabilities.aspectRatios,
      );
    },
  );
});
