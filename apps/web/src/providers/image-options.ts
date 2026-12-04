import {
  IMAGE_ASPECT_RATIO_AUTO,
  IMAGE_RATIOS,
  type ImageGenerationMode,
  type ImageGenerationOptions,
  type ImageOutputOptions,
  calculateGeminiImageSize,
  calculateImageSize,
  calculateOpenAIImageSize,
  getGeminiImageCapabilities,
  getOpenAIImageCapabilities,
  imageModelSupportsAspectRatio,
  normalizeImageAspectRatioSelection,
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
  Pick<ImageGenerationOptions, "quality" | "aspectRatio" | "resolution"> & {
    size?: string | undefined;
    inputFidelity?: "high" | "low" | undefined;
  };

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
  const normalized = value;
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
  result = {
    ...result,
    aspectRatio: normalized.aspectRatio,
    resolution: normalized.resolution,
    ...(mode === "text-to-image" ? { inputFidelity: undefined } : {}),
  };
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
    background,
    outputCompression,
    complexity,
    moderation,
    frameCount,
    frameDurationMs,
    svg,
    size,
    inputFidelity,
  } = value;
  return {
    aspectRatio,
    resolution,
    thinkingLevel,
    quality,
    outputFormat,
    background,
    outputCompression,
    complexity,
    moderation,
    frameCount,
    frameDurationMs,
    svg,
    size,
    inputFidelity,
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
      thinkingLevel: undefined,
    }),
    mode,
  );
  const choices = getImageParameterChoices(model, info, mode);
  const capabilities = info?.imageCapabilities;
  const defaultResolution = capabilities?.defaultResolution ?? "2k";
  const requestedResolution = output.resolution ?? value.resolution;
  const requestedRatio = output.aspectRatio ?? value.aspectRatio;
  const resolution =
    requestedResolution && choices.resolutions.includes(requestedResolution)
      ? requestedResolution
      : choices.resolutions.includes(defaultResolution)
        ? defaultResolution
        : choices.resolutions[0];
  const allowedRatios = Object.values(choices.ratios);
  const aspectRatio = !allowedRatios.length
    ? undefined
    : requestedRatio === IMAGE_ASPECT_RATIO_AUTO
      ? normalizeImageAspectRatioSelection(requestedRatio, allowedRatios)
      : resolveImageOptionsForModel(
          { model, ...output, aspectRatio: requestedRatio, resolution },
          info,
        ).aspectRatio;
  const quality =
    choices.qualities.length > 0
      ? output.quality && choices.qualities.includes(output.quality)
        ? output.quality
        : choices.qualities.includes("high")
          ? "high"
          : choices.qualities[0]
      : undefined;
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
    (!info &&
      getOpenAIImageCapabilities(native.model ?? "").supportsOutputFormat)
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
    (!info &&
      getOpenAIImageCapabilities(native.model ?? "").supportsOutputFormat)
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
  const ratiosFor = (
    ratios: Record<string, string>,
    declared = info?.imageCapabilities,
  ) => {
    const allowed = declared?.aspectRatios;
    if (!imageModelSupportsAspectRatio(declared)) return {};
    if (!allowed) return ratios;
    const values = Object.values(ratios);
    return Object.fromEntries([
      ...Object.entries(ratios).filter(([, ratio]) => allowed.includes(ratio)),
      ...allowed
        .filter((ratio) => !values.includes(ratio))
        .map((ratio) => [ratio, ratio]),
    ]);
  };
  const addon = getImageAddon(model);
  if (addon) {
    const native = addon.getImageCapabilities(model);
    const capabilities = info?.imageCapabilities ?? native.imageCapabilities;
    return {
      ratios: ratiosFor(addon.imageRatios, capabilities),
      resolutions: info?.imageCapabilities?.resolutions ?? native.resolutions,
      formats: capabilities.outputFormats.filter(
        (format) =>
          (format !== "svg" || capabilities.svg?.modes.includes(mode)) &&
          (format !== "gif" || capabilities.gif?.modes.includes(mode)),
      ),
      qualities: capabilities.qualities,
    };
  }
  const native = info?.capabilityModel ?? info?.model ?? model;
  if (isGemini({ model }, info)) {
    const caps = getGeminiImageCapabilities(native);
    return {
      ...caps,
      ratios: ratiosFor(caps.ratios),
      formats: [],
      qualities: [],
    };
  }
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
    ratios: ratiosFor(
      capabilities.requestFields?.includes("aspect_ratio")
        ? (IMAGE_RATIOS as Record<string, string>)
        : caps.supportsOutputFormat && !caps.supportsCustomSize
          ? { square: "1:1", portrait: "2:3", landscape: "3:2" }
          : (IMAGE_RATIOS as Record<string, string>),
    ),
    resolutions: capabilities.resolutions,
    formats: formats.filter(
      (format) =>
        (format !== "svg" || capabilities.svg?.modes.includes(mode)) &&
        (format !== "gif" || capabilities.gif?.modes.includes(mode)),
    ),
    qualities: info?.imageCapabilities
      ? capabilities.qualities
      : info?.supportsOutputFormat
        ? caps.supportsOutputFormat || caps.supportsAspectRatio
          ? caps.qualities
          : ["auto", "low", "medium", "high"]
        : capabilities.qualities,
  };
}
