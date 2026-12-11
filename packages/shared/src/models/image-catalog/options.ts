import {
  IMAGE_RATIOS,
  type ImageRatio,
  parseImageRatio,
  resolveImageOptions,
} from "../../image-generation.js";
import type { resolveImageModelView } from "./registry.js";
import { matchImageAspectRatio, parseTargetAreaSize } from "./size.js";
import type { ImageCatalogInput } from "./types.js";

export type ModelView = ReturnType<typeof resolveImageModelView>;

function validateImageControls(
  input: ImageCatalogInput,
  view: ModelView,
  legacy = false,
) {
  const { capabilities: caps, protocol, openaiWire } = view;
  const { quality, outputFormat, background, task, thinkingLevel } = input;
  if (protocol === "gemini") {
    if (quality !== undefined)
      throw new Error("Gemini images do not support quality.");
    if (
      outputFormat !== undefined &&
      !caps.outputFormats.includes(outputFormat)
    )
      throw new Error(
        "This Gemini model does not support the requested output format.",
      );
    if (background !== undefined && !caps.backgrounds?.includes(background))
      throw new Error(
        "This Gemini model does not support the requested background.",
      );
    if (background === "transparent" && outputFormat === "svg")
      throw new Error("Transparent backgrounds require PNG or WebP output.");
    if (task !== undefined && (task !== "upscale" || !caps.nativeUpscale))
      throw new Error("This Gemini model does not support the requested task.");
    if (task === "upscale" && outputFormat === "svg")
      throw new Error("Gemini native upscale requires raster output.");
    if (task === "upscale" && background !== undefined)
      throw new Error("Gemini native upscale does not support a background.");
    return;
  }
  if (
    thinkingLevel !== undefined &&
    !caps.thinkingLevels?.includes(thinkingLevel)
  )
    throw new Error(
      `This model does not support thinkingLevel "${thinkingLevel}".`,
    );
  if (task === "upscale" && background !== undefined)
    throw new Error("Native upscale does not support background.");
  if (!legacy && task === "upscale" && outputFormat === "svg")
    throw new Error("Native upscale requires raster output.");
  if (outputFormat === "svg" && background === "transparent")
    throw new Error("SVG output does not support transparent background.");
  if (
    quality !== undefined &&
    caps.qualities.length === 0 &&
    !openaiWire.legacyFallbackWireQuality &&
    !legacy
  )
    throw new Error("此模型不支持 quality 参数。");
}

export function resolveGeminiOptions(
  input: ImageCatalogInput,
  view: ModelView,
) {
  const { capabilities: caps } = view;
  validateImageControls(input, view);
  const resolution =
    input.resolution ??
    caps.defaultResolution ??
    (caps.resolutions.includes("2k") ? "2k" : "1k");
  const aspectRatio = matchImageAspectRatio(
    input.aspectRatio ?? "1:1",
    caps.aspectRatios ?? [],
  );
  if (!caps.resolutions.includes(resolution))
    throw new Error(
      `此 Gemini 模型支持的分辨率：${caps.resolutions.join("、")}。`,
    );
  if (
    input.thinkingLevel &&
    !caps.thinkingLevels?.includes(input.thinkingLevel)
  )
    throw new Error(`此 Gemini 模型不支持思考等级 ${input.thinkingLevel}。`);
  const thinkingLevel = input.thinkingLevel ?? caps.defaultThinkingLevel;
  return {
    aspectRatio,
    resolution,
    ...(thinkingLevel ? { thinkingLevel } : {}),
    ...(input.outputFormat !== undefined
      ? { outputFormat: input.outputFormat }
      : {}),
    ...(input.background !== undefined ? { background: input.background } : {}),
    ...(input.task !== undefined ? { task: input.task } : {}),
  };
}

export function resolveOpenAIOptions(
  input: ImageCatalogInput,
  view: ModelView,
  legacy = false,
) {
  const { capabilities: caps, sizeStrategy, openaiWire: wire } = view;
  validateImageControls(input, view, legacy);
  const framing = wire.framing;
  const targetArea =
    sizeStrategy.kind === "custom-bounds" &&
    sizeStrategy.fitMode === "target-area"
      ? sizeStrategy
      : undefined;
  const aspectRatio = input.aspectRatio ?? "1:1";
  const quality = caps.qualities.length
    ? (input.quality ??
      caps.defaultQuality ??
      (caps.qualities.includes("high") ? "high" : caps.qualities[0]))
    : undefined;
  if (targetArea) {
    const resolution = input.resolution ?? caps.defaultResolution ?? "auto";
    if (!caps.resolutions.includes(resolution))
      throw new Error(
        targetArea.resolutionErrorMessage ??
          `Unsupported image resolution: ${resolution}.`,
      );
    if (quality !== undefined && !caps.qualities.includes(quality))
      throw new Error(`此模型不支持质量 ${quality}。`);
    parseImageRatio(aspectRatio);
    const ratio = (Object.entries(IMAGE_RATIOS).find(
      ([, value]) => value === aspectRatio,
    )?.[0] ?? "custom") as ImageRatio;
    if (input.size && input.size !== "auto")
      parseTargetAreaSize(input.size, targetArea);
    return {
      ratio,
      resolution,
      quality,
      aspectRatio,
      customRatio: ratio === "custom" ? aspectRatio : undefined,
      ...(input.size ? { size: input.size } : {}),
    };
  }

  const defaultResolution =
    caps.defaultResolution ?? (framing === "aspect-ratio" ? "auto" : "1k");
  if (framing === "aspect-ratio") {
    if (input.quality !== undefined && quality === undefined)
      throw new Error("此模型不支持 quality 参数。");
    const label = legacy ? "Nano Banana OpenAI" : "OpenAI aspect_ratio";
    if (
      input.aspectRatio !== undefined &&
      !/^[1-9]\d*:[1-9]\d*$/.test(aspectRatio)
    )
      throw new Error(`${label} requests require an integer W:H aspect ratio.`);
    if (legacy ? Boolean(input.size) : input.size !== undefined)
      throw new Error(`${label} requests use aspect_ratio, not size.`);
    const resolution = input.resolution ?? defaultResolution;
    if (!caps.resolutions.includes(resolution))
      throw new Error(
        `${label} models only support resolution ${caps.resolutions.join(", ")}.`,
      );
    if (quality !== undefined && !caps.qualities.includes(quality))
      throw new Error(`此模型不支持质量 ${quality}。`);
    // The standard helper resolves the ratio keys without constraining table tiers.
    const { ratio, customRatio } = resolveImageOptions({ aspectRatio });
    return {
      ratio,
      customRatio,
      aspectRatio,
      resolution,
      ...(quality !== undefined ? { quality } : {}),
      ...(input.thinkingLevel !== undefined
        ? { thinkingLevel: input.thinkingLevel }
        : {}),
    };
  }

  if (quality !== undefined && !caps.qualities.includes(quality))
    throw new Error(`此模型不支持质量 ${quality}。`);
  const useFixedSize =
    caps.outputFormats.length > 0 &&
    input.aspectRatio !== undefined &&
    !input.size &&
    input.outputFormat !== "gif" &&
    input.resolution === "auto";
  const usesFallbackQuality =
    Boolean(wire.legacyFallbackWireQuality) ||
    (legacy && caps.layerDecomposition === "dedicated-model");
  const { quality: fallbackQuality, ...options } = resolveImageOptions({
    ...input,
    quality: usesFallbackQuality ? input.quality : "high",
    resolution:
      (input.size ? "auto" : useFixedSize ? undefined : input.resolution) ??
      (input.outputFormat === "gif" ? "auto" : defaultResolution),
  });
  if (!caps.resolutions.includes(options.resolution))
    throw new Error("此模型仅支持标准尺寸或 auto，请选择 1K 或自动尺寸。");
  return {
    ...options,
    ...(quality !== undefined || usesFallbackQuality
      ? { quality: quality ?? fallbackQuality }
      : {}),
    ...(input.thinkingLevel !== undefined
      ? { thinkingLevel: input.thinkingLevel }
      : {}),
  };
}
