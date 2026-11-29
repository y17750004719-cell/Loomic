import {
  ZHENZHEN_IMAGE_QUALITIES,
  getZhenzhenImageCapabilities,
} from "../image-options.js";
import type { ImageModelInfo } from "./types.js";
import type { ImageSettingsValue } from "./types.js";

export function getZhenzhenImageOutputSummary(
  value: ImageSettingsValue,
  quality = "high",
) {
  const label = ZHENZHEN_IMAGE_QUALITIES.find(
    ([key]) => key === (value.quality ?? quality),
  )?.[1];
  if (value.outputFormat === "gif")
    return `GIF · ${value.frameCount ?? 9} 帧 · ${value.frameDurationMs ?? 200}ms`;
  if (value.outputFormat === "svg") return "SVG · gpt-5.4-mini";
  return `${label} · ${(value.outputFormat ?? "png").toUpperCase()}`;
}

export function normalizeZhenzhenImageOutputOptions(
  model: ImageModelInfo,
  value: ImageSettingsValue,
): ImageSettingsValue {
  const fallback = getZhenzhenImageCapabilities(model.model ?? model.id);
  const capabilities = model.imageCapabilities ?? fallback.imageCapabilities;
  const supportsOutputFormat = model.imageCapabilities
    ? capabilities.outputFormats.length > 0
    : model.supportsOutputFormat === true;
  const size =
    capabilities.supportsExactSize || capabilities.supportsCustomSize
      ? value.size
      : undefined;

  if (!supportsOutputFormat)
    return {
      ...(value.quality && capabilities.qualities.includes(value.quality)
        ? { quality: value.quality }
        : {}),
      ...(size ? { size } : {}),
    };

  const requestedFormat = value.outputFormat;
  const outputFormat = requestedFormat
    ? capabilities.outputFormats.includes(requestedFormat)
      ? requestedFormat
      : "png"
    : undefined;
  const result: ImageSettingsValue = {
    ...value,
    ...(size ? { size } : { size: undefined }),
    ...(outputFormat ? { outputFormat } : { outputFormat: undefined }),
    quality:
      value.quality && capabilities.qualities.includes(value.quality)
        ? value.quality
        : undefined,
    background:
      value.background &&
      capabilities.backgrounds?.includes(value.background) &&
      (value.background !== "transparent" ||
        outputFormat === undefined ||
        outputFormat === "png" ||
        outputFormat === "webp")
        ? value.background
        : undefined,
    outputCompression:
      (outputFormat === "jpg" || outputFormat === "webp") &&
      typeof value.outputCompression === "number" &&
      Number.isFinite(value.outputCompression)
        ? Math.max(0, Math.min(100, Math.round(value.outputCompression)))
        : undefined,
    complexity:
      outputFormat !== "gif" &&
      value.complexity &&
      capabilities.complexityLevels?.includes(value.complexity)
        ? value.complexity
        : undefined,
    moderation:
      value.moderation &&
      capabilities.moderationLevels?.includes(value.moderation)
        ? value.moderation
        : undefined,
    frameCount:
      outputFormat === "gif" && typeof value.frameCount === "number"
        ? Math.max(
            capabilities.gif?.frameCountRange[0] ?? 2,
            Math.min(
              capabilities.gif?.frameCountRange[1] ?? 16,
              Math.round(value.frameCount),
            ),
          )
        : undefined,
    frameDurationMs:
      outputFormat === "gif" && typeof value.frameDurationMs === "number"
        ? Math.max(
            capabilities.gif?.minFrameDurationMs ?? 20,
            Math.round(
              value.frameDurationMs /
                (capabilities.gif?.frameDurationStepMs ?? 10),
            ) * (capabilities.gif?.frameDurationStepMs ?? 10),
          )
        : undefined,
    svg:
      outputFormat === "svg" && capabilities.svg
        ? {
            ...(capabilities.svg.model
              ? { model: capabilities.svg.model }
              : {}),
            ...(value.svg?.reasoning?.effort &&
            capabilities.svg.reasoningEfforts.includes(
              value.svg.reasoning.effort,
            )
              ? { reasoning: value.svg.reasoning }
              : {}),
          }
        : undefined,
  };
  return result;
}
