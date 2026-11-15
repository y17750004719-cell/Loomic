import {
  IMAGE_RATIOS,
  type ImageGenerationMode,
  type ImageGenerationOptions,
  type ImageOutputOptions,
  ZHENZHEN_IMAGE_RATIOS,
  calculateGeminiImageSize,
  calculateImageSize,
  calculateOpenAIImageSize,
  calculateZhenzhenImageSize,
  getGeminiImageCapabilities,
  getOpenAIImageCapabilities,
  getZhenzhenImageCapabilities,
  isZhenzhenImageModel,
  normalizeLegacyImageOutputOptions,
  resolveGeminiImageOptions,
  resolveImageOptions,
  resolveOpenAIImageOptions,
  resolveZhenzhenImageOptions,
} from "@loomic/shared";
import type { ImageModelInfo } from "../lib/server-api";
import {
  getOpenAIImageOutputSummary,
  normalizeOpenAIImageOutputOptions,
} from "./openai/image-options";
import {
  getZhenzhenImageOutputSummary,
  normalizeZhenzhenImageOutputOptions,
} from "./zhenzhen/image-options";

export type ImageSettingsValue = ImageOutputOptions &
  Pick<ImageGenerationOptions, "quality">;

export function getImageOutputSummary(
  model: ImageModelInfo | undefined,
  value: ImageSettingsValue,
  quality?: string,
): string | undefined {
  if (model?.optionsProvider === "zhenzhen" && model.supportsOutputFormat)
    return getZhenzhenImageOutputSummary(value, quality);
  return model?.optionsProvider === "openai"
    ? getOpenAIImageOutputSummary(value)
    : undefined;
}

export function normalizeImageOutputOptionsForModel(
  model: ImageModelInfo | undefined,
  value: ImageSettingsValue,
  mode: ImageGenerationMode = "text-to-image",
): ImageSettingsValue {
  const normalized = normalizeLegacyImageOutputOptions({
    ...value,
  }) as ImageSettingsValue;
  let result = normalized;
  if (model?.optionsProvider === "zhenzhen")
    result = normalizeZhenzhenImageOutputOptions(model, normalized);
  else if (model && isGemini({ model: model.model ?? model.id }, model))
    result = {};
  else if (!model?.supportsOutputFormat)
    result = normalized.quality ? { quality: normalized.quality } : {};
  else if (model.optionsProvider === "openai")
    result = normalizeOpenAIImageOutputOptions(model, normalized);
  else
    result = {
      ...normalized,
      outputFormat:
        normalized.outputFormat === "gif" && !model.supportsGifAnimation
          ? "png"
          : normalized.outputFormat,
    };
  const capabilities = model?.imageCapabilities;
  if (
    result.outputFormat === "svg" &&
    capabilities?.svg &&
    !capabilities.svg.modes.includes(mode)
  )
    result = { ...result, outputFormat: "png", svg: undefined };
  if (model?.optionsProvider === "openai" && result.quality !== undefined) {
    const qualities =
      capabilities?.qualities ??
      getOpenAIImageCapabilities(
        model.capabilityModel ?? model.model ?? model.id,
      ).imageCapabilities.qualities;
    if (!qualities.includes(result.quality))
      result = {
        ...result,
        quality: qualities.includes("high") ? "high" : qualities[0],
      };
  }
  return Object.fromEntries(
    Object.entries(result).filter(([, field]) => field !== undefined),
  ) as ImageSettingsValue;
}

type ImageParameters = ImageGenerationOptions &
  ImageOutputOptions & { model?: string };

function ruleModel(input: ImageParameters, info?: ImageModelInfo) {
  return {
    ...input,
    model: info?.capabilityModel ?? info?.model ?? input.model,
  };
}

function isGemini(input: ImageParameters, info?: ImageModelInfo) {
  return info?.optionsProvider
    ? info.optionsProvider === "gemini"
    : /gemini.*image/i.test(input.model ?? "");
}

export function resolveImageOptionsForModel(
  input: ImageParameters,
  info?: ImageModelInfo,
) {
  if (isZhenzhenImageModel(input.model))
    return resolveZhenzhenImageOptions(input);
  const native = ruleModel(input, info);
  if (isGemini(input, info)) return resolveGeminiImageOptions(native);
  if (
    info?.optionsProvider === "openai" ||
    getOpenAIImageCapabilities(native.model ?? "").supportsOutputFormat
  )
    return resolveOpenAIImageOptions(native);
  return resolveImageOptions(input);
}

export function calculateImageSizeForModel(
  input: ImageParameters,
  info?: ImageModelInfo,
) {
  if (isZhenzhenImageModel(input.model))
    return calculateZhenzhenImageSize(input);
  const native = ruleModel(input, info);
  if (isGemini(input, info)) {
    return calculateGeminiImageSize(native);
  }
  if (
    info?.optionsProvider === "openai" ||
    getOpenAIImageCapabilities(native.model ?? "").supportsOutputFormat
  )
    return calculateOpenAIImageSize(native);
  const options = resolveImageOptions(input);
  return calculateImageSize(
    options.ratio,
    options.resolution,
    options.customRatio,
  );
}

export function getImageParameterChoices(
  model: string,
  info?: ImageModelInfo,
  mode: ImageGenerationMode = "text-to-image",
  resolution?: string,
): {
  ratios: Record<string, string>;
  resolutions: readonly string[];
  formats: readonly string[];
  qualities: readonly string[];
} {
  if (isZhenzhenImageModel(model)) {
    const native = getZhenzhenImageCapabilities(model);
    const capabilities = info?.imageCapabilities ?? native.imageCapabilities;
    return {
      ratios: ZHENZHEN_IMAGE_RATIOS as Record<string, string>,
      resolutions: info?.imageCapabilities?.resolutions ?? native.resolutions,
      formats: capabilities.outputFormats.filter(
        (format) => format !== "svg" || capabilities.svg?.modes.includes(mode),
      ),
      qualities: capabilities.qualities,
    };
  }
  const native = info?.capabilityModel ?? info?.model ?? model;
  if (isGemini({ model }, info))
    return {
      ...getGeminiImageCapabilities(native),
      formats: [],
      qualities: [],
    };
  const caps = getOpenAIImageCapabilities(native);
  const capabilities = info?.imageCapabilities ?? caps.imageCapabilities;
  const formats =
    info?.imageCapabilities?.outputFormats ??
    (caps.imageCapabilities.outputFormats.length
      ? caps.imageCapabilities.outputFormats
      : info?.supportsOutputFormat
        ? ["png", "jpg", "webp"]
        : []);
  return {
    ratios: capabilities.requestFields?.includes("aspect_ratio")
      ? (IMAGE_RATIOS as Record<string, string>)
      : caps.supportsOutputFormat && !caps.supportsCustomSize
        ? { square: "1:1", portrait: "2:3", landscape: "3:2" }
        : (IMAGE_RATIOS as Record<string, string>),
    resolutions: capabilities.resolutions,
    formats: formats.filter(
      (format) => format !== "svg" || capabilities.svg?.modes.includes(mode),
    ),
    qualities:
      info?.imageCapabilities?.qualities ??
      (info?.supportsOutputFormat ? caps.qualities : capabilities.qualities),
  };
}
