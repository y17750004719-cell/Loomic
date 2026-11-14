import {
  ZHENZHEN_IMAGE_QUALITIES,
  type ZhenzhenImageOptions,
  getZhenzhenImageCapabilities,
} from "@loomic/shared";
import type { ImageModelInfo } from "../../lib/server-api";
import type { ImageSettingsValue } from "../image-options";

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
  const stored = value.providerOptions?.zhenzhen;
  const input = (
    typeof stored === "object" && stored !== null && !Array.isArray(stored)
      ? stored
      : {}
  ) as ZhenzhenImageOptions;
  const zhenzhen: ZhenzhenImageOptions = {};
  if (typeof input.size === "string" && input.size.trim())
    zhenzhen.size = input.size.trim();
  const { zhenzhen: _legacyZhenzhen, ...otherProviderOptions } =
    value.providerOptions ?? {};
  const providerOptions = Object.keys(zhenzhen).length
    ? { ...otherProviderOptions, zhenzhen }
    : otherProviderOptions;

  if (!supportsOutputFormat)
    return {
      ...(value.quality && capabilities.qualities.includes(value.quality)
        ? { quality: value.quality }
        : {}),
      ...(Object.keys(providerOptions).length ? { providerOptions } : {}),
    };

  const requestedFormat = value.outputFormat;
  const outputFormat = requestedFormat
    ? capabilities.outputFormats.includes(requestedFormat)
      ? requestedFormat
      : "png"
    : undefined;
  const result: ImageSettingsValue = {
    ...value,
    ...(outputFormat ? { outputFormat } : { outputFormat: undefined }),
    quality:
      value.quality && capabilities.qualities.includes(value.quality)
        ? value.quality
        : undefined,
    background:
      value.background === "opaque" ||
      (value.background === "transparent" &&
        (outputFormat === undefined ||
          outputFormat === "png" ||
          outputFormat === "webp"))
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
      value.moderation === "auto" || value.moderation === "low"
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
  const { providerOptions: _oldProviderOptions, ...commonOptions } = result;
  return {
    ...commonOptions,
    ...(Object.keys(providerOptions).length ? { providerOptions } : {}),
  };
}
