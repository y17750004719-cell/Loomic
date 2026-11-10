import {
  IMAGE_RATIOS,
  type ImageGenerationOptions,
  type ImageOutputOptions,
  ZHENZHEN_IMAGE_OUTPUT_FORMATS,
  ZHENZHEN_IMAGE_RATIOS,
  calculateGeminiImageSize,
  calculateImageSize,
  calculateOpenAIImageSize,
  calculateZhenzhenImageSize,
  getGeminiImageCapabilities,
  getOpenAIImageCapabilities,
  getZhenzhenImageCapabilities,
  isZhenzhenImageModel,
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

export function getImageOutputSummary(
  model: ImageModelInfo | undefined,
  value: ImageOutputOptions,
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
  value: ImageOutputOptions,
): ImageOutputOptions {
  if (model?.optionsProvider === "zhenzhen")
    return normalizeZhenzhenImageOutputOptions(model, value);
  if (!model?.supportsOutputFormat) return {};
  if (model.optionsProvider === "openai")
    return normalizeOpenAIImageOutputOptions(model, value);
  return {
    outputFormat:
      value.outputFormat === "gif" && !model.supportsGifAnimation
        ? "png"
        : value.outputFormat,
  };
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
  return (
    info?.optionsProvider === "gemini" ||
    /gemini.*image/i.test(input.model ?? "")
  );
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
): {
  ratios: Record<string, string>;
  resolutions: readonly string[];
  formats: readonly string[];
  qualities: readonly string[];
} {
  if (isZhenzhenImageModel(model))
    return {
      ratios: ZHENZHEN_IMAGE_RATIOS as Record<string, string>,
      resolutions: getZhenzhenImageCapabilities(model).resolutions,
      formats: [...ZHENZHEN_IMAGE_OUTPUT_FORMATS],
      qualities: ["auto", "low", "medium", "high", "xhigh", "max"],
    };
  const native = info?.capabilityModel ?? info?.model ?? model;
  if (isGemini({ model }, info))
    return {
      ...getGeminiImageCapabilities(native),
      formats: [],
      qualities: [],
    };
  const caps = getOpenAIImageCapabilities(native);
  return {
    ratios:
      caps.supportsOutputFormat && !caps.supportsCustomSize
        ? { square: "1:1", portrait: "2:3", landscape: "3:2" }
        : (IMAGE_RATIOS as Record<string, string>),
    resolutions: caps.resolutions,
    formats: caps.supportsOutputFormat
      ? ["png", "jpg", "webp", ...(caps.supportsGifAnimation ? ["gif"] : [])]
      : info?.supportsOutputFormat
        ? ["png", "jpg", "webp"]
        : [],
    qualities: caps.qualities,
  };
}
