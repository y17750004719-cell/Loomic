import {
  type ImageCustomSizeBounds,
  type ImageGenerationOptions,
  type ImageModelCapabilities,
  type ImageOutputOptions,
  type ImageResolution,
  calculateImageSize,
  parseImageRatio,
  resolveImageOptions,
} from "../image-generation.js";
import { calculateGeminiImageSize, isGeminiNanoBanana3 } from "./gemini.js";
import { getNanoBananaCapabilities } from "./nano-image.js";
import {
  calculateSeedreamImageSize,
  getSeedreamImageCapabilities,
  resolveSeedreamImageOptions,
} from "./seedream-image.js";

import { getSeedreamLayerDecompositionCapabilities } from "./seedream-layer-decomposition.js";

export const OPENAI_CUSTOM_SIZE_BOUNDS: ImageCustomSizeBounds = {
  maxEdge: 3840,
  minArea: 655_360,
  maxArea: 8_294_400,
  minRatio: 1 / 3,
  maxRatio: 3,
  align: 16,
};

export type OpenAIImageBackground = "auto" | "opaque" | "transparent";
export type OpenAIImageComplexity = "low" | "medium" | "high";

export interface OpenAIImageOptions {
  size?: string | undefined;
  inputFidelity?: "high" | "low" | undefined;
}

type OpenAIImageInput = ImageGenerationOptions &
  ImageOutputOptions & {
    model?: string | undefined;
    aspectRatioMode?: "provider" | undefined;
  };

export function getOpenAIImageCapabilities(model: string) {
  const dedicatedCapabilities =
    getSeedreamLayerDecompositionCapabilities(model);
  const nativeModel =
    model.trim().toLowerCase().split(/[/:]/).at(-1)?.trim() ?? "";
  const nanoCapabilities = getNanoBananaCapabilities(model);
  const nanoBanana = nanoCapabilities !== undefined;
  const seedreamCapabilities = getSeedreamImageCapabilities(nativeModel);
  const isSeedream = seedreamCapabilities !== undefined;
  // Custom OpenAI-compatible relays may expose Zhenzhen model aliases.
  const supportsGifAnimation =
    /^(?:gpt-image-2\.6-(?:sunburst|flare)|zhenzhen-image-g-v2\.6-(?:sunburst|flare|lowprice))(?:-\d{4}-\d{2}-\d{2})?$/.test(
      nativeModel,
    );
  const gptImage =
    /^(?:gpt-image-1(?:-mini|\.5)?|gpt-image-2|gpt-image-2\.5(?:-(?:sunburst|flare))?|gpt-image-2\.6-(?:sunburst|flare)|chatgpt-image-latest)(?:-\d{4}-\d{2}-\d{2})?$/.test(
      nativeModel,
    ) || supportsGifAnimation;
  const customSize =
    isSeedream ||
    /^(?:gpt-image-2|gpt-image-2\.[56]-(?:sunburst|flare))(?:-\d{4}-\d{2}-\d{2})?$/.test(
      nativeModel,
    );
  const supportsEditMask =
    /^gpt-image-2\.[56]-(?:sunburst|flare)(?:-\d{4}-\d{2}-\d{2})?$/.test(
      nativeModel,
    );
  const extendedQuality =
    supportsGifAnimation ||
    /^gpt-image-2\.5-(?:sunburst|flare)(?:-|$)/.test(nativeModel);
  const supportsComplexity =
    /^gpt-image-2\.[56]-(?:sunburst|flare)(?:-|$)/.test(nativeModel);
  const supportsSvgOutput = supportsGifAnimation;
  const qualities = extendedQuality
    ? ["auto", "low", "medium", "high", "xhigh", "max"]
    : ["auto", "low", "medium", "high"];
  const resolutions =
    dedicatedCapabilities?.resolutions ??
    nanoCapabilities?.resolutions ??
    seedreamCapabilities?.resolutions ??
    (gptImage && !customSize ? ["1k", "auto"] : ["1k", "2k", "4k", "auto"]);
  const inputFidelities: ("high" | "low")[] = /^gpt-image-1\.5(?:-|$)/.test(
    nativeModel,
  )
    ? ["low", "high"]
    : /^gpt-image-1-mini(?:-|$)/.test(nativeModel)
      ? ["low"]
      : [];
  const imageCapabilities: ImageModelCapabilities = dedicatedCapabilities ??
    nanoCapabilities ??
    seedreamCapabilities ?? {
      outputFormats: gptImage
        ? [
            "png",
            "jpg",
            "webp",
            ...(supportsGifAnimation ? (["gif"] as const) : []),
            ...(supportsSvgOutput ? (["svg"] as const) : []),
          ]
        : [],
      qualities: gptImage ? qualities : [],
      resolutions,
      defaultResolution: resolutions.includes("2k") ? "2k" : resolutions[0],
      inputModes: gptImage ? ["text-to-image", "image-to-image"] : [],
      maxInputImages: gptImage ? 16 : 1,
      ...(/^(?:gpt-image-1(?:-mini|\.5)?|gpt-image-2\.[56]-(?:sunburst|flare))(?:-\d{4}-\d{2}-\d{2})?$/.test(
        nativeModel,
      )
        ? {
            transparentBackground: true,
            backgrounds: ["auto", "opaque", "transparent"],
          }
        : gptImage
          ? { backgrounds: ["auto", "opaque"] }
          : {}),
      maxOutputs: 1,
      ...(gptImage
        ? { supportsOutputCompression: true, moderationLevels: ["auto", "low"] }
        : {}),
      supportsCustomSize: customSize,
      ...(customSize ? { customSize: OPENAI_CUSTOM_SIZE_BOUNDS } : {}),
      ...(supportsEditMask ? { supportsEditMask: true } : {}),
      ...(gptImage && !customSize
        ? {
            supportsExactSize: true,
            aspectRatios: ["1:1", "3:2", "2:3"],
            exactSizes: ["1024x1024", "1536x1024", "1024x1536"] as const,
          }
        : {}),
      ...(supportsComplexity
        ? { complexityLevels: ["low", "medium", "high"] as const }
        : {}),
      ...(inputFidelities.length ? { inputFidelities } : {}),
      ...(supportsSvgOutput
        ? {
            svg: {
              modes: ["text-to-image", "image-to-image"] as const,
              allowCustomModel: true,
              reasoningEfforts: [
                "none",
                "minimal",
                "low",
                "medium",
                "high",
                "xhigh",
                "max",
              ] as const,
            },
          }
        : {}),
      ...(supportsGifAnimation
        ? {
            gif: {
              modes: ["text-to-image"] as const,
              frameCountRange: [2, 16] as const,
              minFrameDurationMs: 20,
              defaultFrameCount: 9,
              defaultFrameDurationMs: 200,
            },
          }
        : {}),
    };
  return {
    supportsOutputFormat:
      gptImage || isSeedream || Boolean(dedicatedCapabilities),
    supportsAspectRatio: nanoBanana,
    supportsQuality:
      gptImage || (nanoBanana && nanoCapabilities.qualities.length > 0),
    supportsGifAnimation,
    supportsSvgOutput,
    supportsComplexity,
    supportsCustomSize: customSize,
    qualities: nanoCapabilities
      ? [...nanoCapabilities.qualities]
      : gptImage
        ? qualities
        : [],
    resolutions,
    ...(!nanoBanana
      ? { maxInputImages: isSeedream ? 10 : gptImage ? 16 : 1 }
      : {}),
    imageInputTransport:
      isSeedream || dedicatedCapabilities
        ? ("generations-json" as const)
        : ("edits-multipart" as const),
    inputFidelities,
    imageCapabilities,
  };
}

export function resolveOpenAIImageOptions(input: OpenAIImageInput) {
  const caps = getOpenAIImageCapabilities(input.model ?? "");
  if (getSeedreamImageCapabilities(input.model ?? ""))
    return resolveSeedreamImageOptions(input);
  const nanoWithoutQuality = caps.supportsAspectRatio && !caps.supportsQuality;
  if (nanoWithoutQuality && input.quality !== undefined)
    throw new Error("此模型不支持 quality 参数。");
  const quality = caps.supportsQuality ? (input.quality ?? "high") : undefined;
  const nativeSize = input.size;
  const inputAspect = input.aspectRatio;
  if (
    caps.supportsAspectRatio &&
    inputAspect !== undefined &&
    !/^[1-9]\d*:[1-9]\d*$/.test(inputAspect)
  )
    throw new Error(
      "Nano Banana OpenAI requests require an integer W:H aspect ratio.",
    );
  if (caps.supportsAspectRatio && nativeSize)
    throw new Error("Nano Banana OpenAI requests use aspect_ratio, not size.");
  const nanoResolution =
    input.resolution ?? caps.imageCapabilities.defaultResolution ?? "auto";
  if (caps.supportsAspectRatio && !caps.resolutions.includes(nanoResolution))
    throw new Error(
      `Nano Banana OpenAI models only support resolution ${caps.resolutions.join(", ")}.`,
    );
  if (
    quality !== undefined &&
    caps.supportsQuality &&
    !caps.qualities.includes(quality)
  )
    throw new Error(`此模型不支持质量 ${quality}。`);
  // Native OpenAI sends size rather than aspect_ratio for still images.
  const useFixedSize =
    caps.supportsOutputFormat &&
    inputAspect !== undefined &&
    !nativeSize &&
    input.outputFormat !== "gif" &&
    input.resolution === "auto";
  const resolved = resolveImageOptions({
    ...input,
    ...(quality !== undefined
      ? {
          quality: ["auto", "low", "medium", "high"].includes(quality)
            ? quality
            : "high",
        }
      : {}),
    resolution: caps.supportsAspectRatio
      ? nanoResolution
      : ((nativeSize ? "auto" : useFixedSize ? undefined : input.resolution) ??
        (input.outputFormat === "gif"
          ? "auto"
          : caps.resolutions.includes("2k")
            ? "2k"
            : "1k")),
  });
  if (
    !caps.supportsAspectRatio &&
    !caps.resolutions.includes(resolved.resolution)
  )
    throw new Error("此模型仅支持标准尺寸或 auto，请选择 1K 或自动尺寸。");
  const { quality: defaultQuality, ...options } = resolved;
  return {
    ...options,
    ...(!nanoWithoutQuality ? { quality: quality ?? defaultQuality } : {}),
  };
}

/** The displayed dimensions and the wire size share the same model rules. */
export function calculateOpenAIImageSize(input: OpenAIImageInput) {
  if (getSeedreamImageCapabilities(input.model ?? ""))
    return calculateSeedreamImageSize(input);
  const options = resolveOpenAIImageOptions(input);
  const nativeSize = input.size;
  const caps = getOpenAIImageCapabilities(input.model ?? "");
  if (caps.supportsAspectRatio && isGeminiNanoBanana3(input.model ?? ""))
    return {
      ...calculateGeminiImageSize({
        model: input.model,
        aspectRatio: options.aspectRatio,
        resolution: options.resolution,
      }),
      size:
        options.resolution === "auto"
          ? "auto"
          : options.resolution.toUpperCase(),
    };
  if (nativeSize === "auto" || (!nativeSize && options.resolution === "auto"))
    return { width: 1024, height: 1024, size: "auto" };
  if (caps.supportsAspectRatio)
    return {
      ...calculateImageSize(
        options.ratio,
        options.resolution as ImageResolution,
        options.customRatio,
      ),
      size: options.resolution.toUpperCase(),
    };
  let width: number;
  let height: number;
  if (nativeSize) {
    const match = /^(\d+)x(\d+)$/.exec(nativeSize);
    if (!match) throw new Error("OpenAI size 应为 auto 或 WIDTHxHEIGHT。");
    width = Number(match[1]);
    height = Number(match[2]);
  } else {
    ({ width, height } = calculateImageSize(
      options.ratio,
      options.resolution as ImageResolution,
      options.customRatio,
    ));
    if (caps.supportsCustomSize && input.outputFormat !== "gif") {
      const scale = Math.min(
        1,
        3840 / Math.max(width, height),
        Math.sqrt(8_294_400 / (width * height)),
      );
      width = Math.floor((width * scale) / 16) * 16;
      height = Math.floor((height * scale) / 16) * 16;
    }
  }
  if (caps.supportsCustomSize && input.outputFormat !== "gif") {
    const ratio = nativeSize
      ? width / height
      : parseImageRatio(options.aspectRatio);
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width % 16 ||
      height % 16 ||
      Math.max(width, height) > 3840 ||
      ratio < 1 / 3 ||
      ratio > 3 ||
      width * height < 655_360 ||
      width * height > 8_294_400
    )
      throw new Error(
        "此模型的尺寸需为 16 的倍数、比例在 1:3 至 3:1、长边不超过 3840px、总像素为 655,360–8,294,400。请说明限制后由用户选择调整。",
      );
  } else if (
    caps.supportsOutputFormat &&
    !caps.supportsCustomSize &&
    !["1024x1024", "1536x1024", "1024x1536"].includes(`${width}x${height}`)
  )
    throw new Error("此模型仅支持 1024x1024、1536x1024、1024x1536 或 auto。");
  return { width, height, size: `${width}x${height}` };
}
