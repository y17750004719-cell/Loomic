import {
  IMAGE_RATIOS,
  type ImageGenerationMode,
  type ImageGenerationOptions,
  type ImageOutputOptions,
  calculateGeminiImageSize,
  calculateImageSize,
  calculateOpenAIImageSize,
  getGeminiImageCapabilities,
  getOpenAIImageCapabilities,
  normalizeLegacyImageOutputOptions,
  resolveGeminiImageOptions,
  resolveImageOptions,
  resolveOpenAIImageOptions,
} from "@loomic/shared";
import type { ImageModelInfo } from "../lib/server-api";
import { getImageAddon, getOptionsAddon } from "./addons";
import {
  getOpenAIImageOutputSummary,
  normalizeOpenAIImageOutputOptions,
} from "./openai/image-options";

export type ImageSettingsValue = ImageOutputOptions &
  Pick<ImageGenerationOptions, "quality">;

export function getImageOutputSummary(
  model: ImageModelInfo | undefined,
  value: ImageSettingsValue,
  quality?: string,
): string | undefined {
  const addon = getOptionsAddon(model?.optionsProvider);
  if (addon && model?.supportsOutputFormat)
    return addon.imageOutputSummary(value, quality);
  return model?.optionsProvider === "openai"
    ? getOpenAIImageOutputSummary(value)
    : undefined;
}

export function normalizeImageOutputOptionsForModel(
  model: ImageModelInfo | undefined,
  value: ImageSettingsValue,
  mode: ImageGenerationMode = "text-to-image",
): ImageSettingsValue {
  const addon =
    getOptionsAddon(model?.optionsProvider) ?? getImageAddon(model?.id);
  const legacyAddon =
    addon ??
    Object.keys(value.providerOptions ?? {})
      .map(getOptionsAddon)
      .find(Boolean);
  const { model: _legacyModel, ...normalized } = (
    legacyAddon
      ? legacyAddon.normalizeLegacyImageOutputOptions({
          ...value,
          model: model?.id,
        })
      : normalizeLegacyImageOutputOptions(value)
  ) as ImageSettingsValue & { model?: string };
  let result = normalized;
  const optionsAddon = getOptionsAddon(model?.optionsProvider);
  if (model && optionsAddon)
    result = optionsAddon.normalizeImageOutputOptions(model, normalized);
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

export type WorkflowImageSettings = ImageSettingsValue & {
  aspectRatio?: string | undefined;
  resolution?: string | undefined;
  thinkingLevel?: "minimal" | "medium" | "high" | undefined;
};

export function readWorkflowImageSettings(
  value: WorkflowImageSettings,
): WorkflowImageSettings {
  const {
    aspectRatio,
    resolution,
    thinkingLevel,
    quality,
    outputFormat,
    providerOptions,
    background,
    outputCompression,
    complexity,
    moderation,
    frameCount,
    frameDurationMs,
    svg,
  } = value;
  return {
    aspectRatio,
    resolution,
    thinkingLevel,
    quality,
    outputFormat,
    providerOptions,
    background,
    outputCompression,
    complexity,
    moderation,
    frameCount,
    frameDurationMs,
    svg,
  };
}

export function normalizeWorkflowImageSettings(
  model: string,
  info: ImageModelInfo | undefined,
  value: WorkflowImageSettings,
  mode: ImageGenerationMode,
): WorkflowImageSettings {
  const output = normalizeImageOutputOptionsForModel(
    info,
    readWorkflowImageSettings({
      ...value,
      aspectRatio: undefined,
      resolution: undefined,
      thinkingLevel: undefined,
    }),
    mode,
  );
  const choices = getImageParameterChoices(model, info, mode);
  const capabilities = info?.imageCapabilities;
  const defaultResolution = capabilities?.defaultResolution ?? "2k";
  const resolution =
    value.resolution && choices.resolutions.includes(value.resolution)
      ? value.resolution
      : choices.resolutions.includes(defaultResolution)
        ? defaultResolution
        : choices.resolutions[0];
  const aspectRatio = resolveImageOptionsForModel(
    {
      model,
      customRatio: value.aspectRatio,
      resolution,
      ...output,
      ...(value.aspectRatio
        ? {
            ratio: (Object.entries(choices.ratios).find(
              ([, ratio]) => ratio === value.aspectRatio,
            )?.[0] ?? "custom") as ImageGenerationOptions["ratio"],
          }
        : {}),
    },
    info,
  ).aspectRatio;
  const quality =
    output.quality && choices.qualities.includes(output.quality)
      ? output.quality
      : choices.qualities.includes("high")
        ? "high"
        : choices.qualities[0];
  const thinkingLevel =
    capabilities?.thinkingLevels?.find(
      (level) => level === value.thinkingLevel,
    ) ??
    capabilities?.defaultThinkingLevel ??
    capabilities?.thinkingLevels?.[0];
  const outputFormat =
    output.outputFormat && choices.formats.includes(output.outputFormat)
      ? output.outputFormat
      : undefined;
  return {
    ...output,
    aspectRatio,
    resolution,
    quality,
    thinkingLevel,
    outputFormat,
    svg: outputFormat === "svg" ? output.svg : undefined,
    frameCount: outputFormat === "gif" ? output.frameCount : undefined,
    frameDurationMs:
      outputFormat === "gif" ? output.frameDurationMs : undefined,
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
  return info?.optionsProvider
    ? info.optionsProvider === "gemini"
    : /gemini.*image/i.test(input.model ?? "");
}

export function resolveImageOptionsForModel(
  input: ImageParameters,
  info?: ImageModelInfo,
) {
  const addon = getImageAddon(input.model);
  if (addon) return addon.resolveImageOptions(input);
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
  const addon = getImageAddon(input.model);
  if (addon) return addon.calculateImageSize(input);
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
  const addon = getImageAddon(model);
  if (addon) {
    const native = addon.getImageCapabilities(model);
    const capabilities = info?.imageCapabilities ?? native.imageCapabilities;
    return {
      ratios: addon.imageRatios,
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
