import { sanitizeReusableVideoMetadata } from "@loomic/addon-zhenzhen/server/video-models";
import {
  type ImagePreferenceParams,
  type VideoPreferenceParams,
  imagePreferenceParamsSchema,
  normalizeImageAspectRatioSelection,
  videoPreferenceParamsSchema,
} from "@loomic/shared";
import { getVideoAddon } from "../providers/addons";
import {
  getImageParameterChoices,
  normalizeImageOutputOptionsForModel,
} from "../providers/image-options";
import type { ImageModelInfo, VideoModelInfo } from "./server-api";

export function sanitizeImagePreferenceForModel(
  params: ImagePreferenceParams,
  model: ImageModelInfo,
): ImagePreferenceParams {
  const native = normalizeImageOutputOptionsForModel(model, params);
  const choices = getImageParameterChoices(
    model.id,
    model,
    "text-to-image",
    params.resolution,
  );
  const caps = model.imageCapabilities;
  return imagePreferenceParamsSchema.parse({
    aspectRatio: normalizeImageAspectRatioSelection(
      params.aspectRatio,
      Object.values(choices.ratios),
    ),
    resolution:
      params.resolution && choices.resolutions.includes(params.resolution)
        ? params.resolution
        : undefined,
    quality:
      params.quality && choices.qualities.includes(params.quality)
        ? params.quality
        : undefined,
    thinkingLevel:
      params.thinkingLevel &&
      caps?.thinkingLevels?.includes(params.thinkingLevel)
        ? params.thinkingLevel
        : undefined,
    outputFormat:
      params.outputFormat && choices.formats.includes(params.outputFormat)
        ? params.outputFormat
        : undefined,
    background: caps?.backgrounds?.includes(native.background ?? "auto")
      ? native.background
      : undefined,
    outputCompression: caps?.supportsOutputCompression
      ? native.outputCompression
      : undefined,
    complexity: caps?.complexityLevels?.includes(native.complexity ?? "high")
      ? native.complexity
      : undefined,
    moderation: caps?.moderationLevels?.includes(native.moderation ?? "auto")
      ? native.moderation
      : undefined,
    frameCount: params.outputFormat === "gif" ? native.frameCount : undefined,
    frameDurationMs:
      params.outputFormat === "gif" ? native.frameDurationMs : undefined,
    svg: params.outputFormat === "svg" ? native.svg : undefined,
  });
}

export function isVideoPreferenceModel(model: VideoModelInfo): boolean {
  const rules = model.rules as { operation?: string } | undefined;
  return !rules?.operation || rules.operation === "generate";
}

export function sanitizeVideoPreferenceForModel(
  params: VideoPreferenceParams,
  model: VideoModelInfo,
): VideoPreferenceParams {
  const limits = model.limits;
  const reusable = getVideoAddon(model.id)
    ? sanitizeReusableVideoMetadata(
        model.model ?? model.id.split(":").slice(1).join(":"),
        params.providerOptions?.zhenzhen?.metadata,
      )
    : {};
  return videoPreferenceParamsSchema.parse({
    aspectRatio:
      params.aspectRatio &&
      (!limits?.allowedAspectRatios ||
        limits.allowedAspectRatios.includes(params.aspectRatio))
        ? params.aspectRatio
        : undefined,
    resolution:
      params.resolution &&
      (!limits?.allowedResolutions ||
        limits.allowedResolutions.includes(params.resolution))
        ? params.resolution
        : undefined,
    duration:
      params.duration !== undefined &&
      !limits?.durationMode &&
      (!limits || params.duration <= limits.maxDuration) &&
      (!limits?.allowedDurations ||
        limits.allowedDurations.includes(params.duration))
        ? params.duration
        : undefined,
    enableAudio:
      model.capabilities?.audio && model.capabilities.audioToggle !== false
        ? params.enableAudio
        : undefined,
    providerOptions: Object.keys(reusable).length
      ? { zhenzhen: { metadata: reusable } }
      : undefined,
  });
}
