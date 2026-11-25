import {
  type ImageGenerationOptions,
  type ImageModelCapabilities,
  type ImageOutputOptions,
  calculateImageSize,
  parseImageRatio,
  resolveImageOptions,
} from "../image-generation.js";
import { getNanoBananaCapabilities } from "./nano-image.js";

export type OpenAIImageBackground = "auto" | "opaque" | "transparent";
export type OpenAIImageComplexity = "low" | "medium" | "high";

export interface OpenAIImageOptions {
  size?: string | undefined;
  inputFidelity?: "high" | "low" | undefined;
}

export function getOpenAIImageCapabilities(model: string) {
  const nativeModel = model.split(":").at(-1)?.trim().toLowerCase() ?? "";
  const nanoCapabilities = getNanoBananaCapabilities(nativeModel);
  const nanoBanana = nanoCapabilities !== undefined;
  const supportsGifAnimation =
    /^(?:gpt-image-2\.6-(?:sunburst|flare)|zhenzhen-image-g-v2\.6-(?:sunburst|flare|lowprice))(?:-\d{4}-\d{2}-\d{2})?$/.test(
      nativeModel,
    );
  const gptImage =
    /^(?:gpt-image-1(?:-mini|\.5)?|gpt-image-2|gpt-image-2\.5(?:-(?:sunburst|flare))?|gpt-image-2\.6-(?:sunburst|flare)|chatgpt-image-latest)(?:-\d{4}-\d{2}-\d{2})?$/.test(
      nativeModel,
    ) || supportsGifAnimation;
  const customSize =
    /^(?:gpt-image-2|gpt-image-2\.[56]-(?:sunburst|flare))(?:-\d{4}-\d{2}-\d{2})?$/.test(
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
  const resolutions = nanoBanana
    ? ["auto"]
    : gptImage && !customSize
      ? ["1k", "auto"]
      : ["1k", "2k", "4k", "auto"];
  const inputFidelities: ("high" | "low")[] = /^gpt-image-1\.5(?:-|$)/.test(
    nativeModel,
  )
    ? ["low", "high"]
    : /^gpt-image-1-mini(?:-|$)/.test(nativeModel)
      ? ["low"]
      : [];
  const imageCapabilities: ImageModelCapabilities = nanoCapabilities ?? {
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
    inputModes: gptImage ? ["text-to-image", "image-to-image"] : [],
    maxInputImages: gptImage ? 16 : 1,
    ...(/^(?:gpt-image-1(?:-mini|\.5)?|gpt-image-2\.[56]-(?:sunburst|flare))(?:-\d{4}-\d{2}-\d{2})?$/.test(
      nativeModel,
    )
      ? { transparentBackground: true }
      : {}),
    maxOutputs: 1,
    supportsCustomSize: customSize,
    ...(supportsComplexity
      ? { complexityLevels: ["low", "medium", "high"] as const }
      : {}),
    ...(inputFidelities.length ? { inputFidelities } : {}),
    ...(supportsSvgOutput
      ? {
          svg: {
            modes: ["text-to-image", "image-to-image"] as const,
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
          },
        }
      : {}),
  };
  return {
    supportsOutputFormat: gptImage,
    supportsAspectRatio: nanoBanana,
    supportsQuality: gptImage || nanoBanana,
    supportsGifAnimation,
    supportsSvgOutput,
    supportsComplexity,
    supportsCustomSize: customSize,
    qualities,
    resolutions,
    ...(!nanoBanana ? { maxInputImages: gptImage ? 16 : 1 } : {}),
    inputFidelities,
    imageCapabilities,
  };
}

export function resolveOpenAIImageOptions(
  input: ImageGenerationOptions &
    ImageOutputOptions & { model?: string | undefined },
) {
  const caps = getOpenAIImageCapabilities(input.model ?? "");
  const quality = caps.supportsQuality ? (input.quality ?? "high") : "high";
  const nativeSize = (
    input.providerOptions?.openai as OpenAIImageOptions | undefined
  )?.size;
  if (caps.supportsAspectRatio && nativeSize)
    throw new Error("Nano Banana OpenAI requests use aspect_ratio, not size.");
  if (caps.supportsQuality && !caps.qualities.includes(quality))
    throw new Error(`此模型不支持质量 ${quality}。`);
  const resolved = resolveImageOptions({
    ...input,
    quality: "high",
    resolution: caps.supportsAspectRatio
      ? "auto"
      : ((nativeSize ? "auto" : input.resolution) ??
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
  return { ...resolved, quality };
}

/** The displayed dimensions and the wire size share the same model rules. */
export function calculateOpenAIImageSize(
  input: ImageGenerationOptions &
    ImageOutputOptions & { model?: string | undefined },
) {
  const options = resolveOpenAIImageOptions(input);
  const nativeSize = (
    input.providerOptions?.openai as OpenAIImageOptions | undefined
  )?.size;
  const caps = getOpenAIImageCapabilities(input.model ?? "");
  if (caps.supportsAspectRatio)
    return { width: 1024, height: 1024, size: "auto" };
  if (nativeSize === "auto" || (!nativeSize && options.resolution === "auto"))
    return { width: 1024, height: 1024, size: "auto" };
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
      options.resolution,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Read shared settings from legacy provider namespaces without mutating them. */
export function normalizeLegacyOpenAIImageOptions(
  value: unknown,
  snakeCase = false,
): unknown {
  if (!isRecord(value)) return value;
  const result = { ...value };
  const optionsKey = snakeCase ? "provider_options" : "providerOptions";
  const providerOptions = result[optionsKey];
  if (providerOptions !== undefined && !isRecord(providerOptions)) return value;
  const nextProviders = { ...(providerOptions ?? {}) };
  const rootKeys = [
    ["n", "n"],
    ["background", "background"],
    [
      "outputCompression",
      snakeCase ? "output_compression" : "outputCompression",
    ],
    ["complexity", "complexity"],
    ["moderation", "moderation"],
    ["frameCount", snakeCase ? "frame_count" : "frameCount"],
    ["frameDurationMs", snakeCase ? "frame_duration_ms" : "frameDurationMs"],
    ["svg", "svg"],
  ] as const;
  const gifOptions = result.gifOptions;
  if (gifOptions !== undefined && !isRecord(gifOptions)) return value;
  for (const [namespace, options] of Object.entries(nextProviders)) {
    if (options !== undefined && !isRecord(options)) return value;
    if (!isRecord(options) || namespace !== "openai") continue;
    const migrated = { ...options };
    for (const [field, rootKey] of rootKeys) {
      const nestedValue =
        migrated[field] ?? (snakeCase ? migrated[rootKey] : undefined);
      if (result[rootKey] === undefined && nestedValue !== undefined)
        result[rootKey] = nestedValue;
      delete migrated[field];
      if (snakeCase) delete migrated[rootKey];
    }
    if (result.quality === undefined && migrated.quality !== undefined)
      result.quality = migrated.quality;
    // Remove the legacy key so strict request schemas do not receive it.
    // biome-ignore lint/performance/noDelete: the property must be absent.
    delete migrated.quality;
    if (Object.keys(migrated).length) nextProviders[namespace] = migrated;
    else delete nextProviders[namespace];
  }
  if (isRecord(gifOptions)) {
    const frameCountKey = snakeCase ? "frame_count" : "frameCount";
    const frameDurationKey = snakeCase
      ? "frame_duration_ms"
      : "frameDurationMs";
    const legacyGifOptions = Object.fromEntries(
      Object.entries(gifOptions).filter(
        ([key]) =>
          ![
            "frameCount",
            "frameDurationMs",
            ...(snakeCase ? ["frame_count", "frame_duration_ms"] : []),
          ].includes(key),
      ),
    );
    const frameCount =
      gifOptions.frameCount ?? (snakeCase ? gifOptions.frame_count : undefined);
    const frameDurationMs =
      gifOptions.frameDurationMs ??
      (snakeCase ? gifOptions.frame_duration_ms : undefined);
    if (result[frameCountKey] === undefined && frameCount !== undefined)
      result[frameCountKey] = frameCount;
    if (result[frameDurationKey] === undefined && frameDurationMs !== undefined)
      result[frameDurationKey] = frameDurationMs;
    // Keep malformed legacy fields visible to the strict schema instead of
    // silently dropping them during compatibility normalization.
    if (Object.keys(legacyGifOptions).length) return value;
  }
  // Remove the legacy key so strict request schemas do not receive it.
  // biome-ignore lint/performance/noDelete: the property must be absent.
  delete result.gifOptions;
  if (Object.keys(nextProviders).length) result[optionsKey] = nextProviders;
  else delete result[optionsKey];
  return result;
}
