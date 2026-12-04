import {
  calculateOpenAIImageSize,
  getOpenAIImageCapabilities,
} from "@loomic/shared";
import type { ImageModelInfo } from "../../lib/server-api";
import type { ImageSettingsValue } from "../image-options";

export function getOpenAIImageOutputSummary(
  value: ImageSettingsValue,
): string | undefined {
  if (value.outputFormat === "gif")
    return `GIF · ${value.frameCount ?? 9} 帧 · ${value.frameDurationMs ?? 200}ms`;
  if (value.outputFormat === "svg")
    return `SVG${value.svg?.model ? ` · ${value.svg.model}` : ""}`;
  return value.size
    ? `${value.outputFormat?.toUpperCase() ?? "图片"} · ${value.size}`
    : undefined;
}

export function normalizeOpenAIImageOutputOptions(
  model: ImageModelInfo,
  value: ImageSettingsValue,
): ImageSettingsValue {
  const capabilities =
    model.imageCapabilities ??
    getOpenAIImageCapabilities(model.capabilityModel ?? model.model ?? model.id)
      .imageCapabilities;
  const outputFormat = value.outputFormat;
  const fallbackFormat = capabilities.outputFormats.includes("png")
    ? "png"
    : capabilities.outputFormats[0];
  const format =
    outputFormat && capabilities.outputFormats.includes(outputFormat)
      ? outputFormat
      : outputFormat
        ? fallbackFormat
        : undefined;
  const size = (() => {
    if (capabilities.supportsExactSize)
      return capabilities.exactSizes?.includes(value.size ?? "")
        ? value.size
        : undefined;
    if (!capabilities.supportsCustomSize || !value.size) return undefined;
    try {
      calculateOpenAIImageSize({
        model: model.capabilityModel ?? model.model ?? model.id,
        size: value.size,
      });
      return value.size;
    } catch {
      return undefined;
    }
  })();
  const inputFidelity = value.inputFidelity;

  const result: ImageSettingsValue = {
    ...value,
    size,
    inputFidelity:
      inputFidelity && capabilities.inputFidelities?.includes(inputFidelity)
        ? inputFidelity
        : undefined,
    ...(format ? { outputFormat: format } : { outputFormat: undefined }),
    background:
      value.background &&
      capabilities.backgrounds?.includes(value.background) &&
      (value.background !== "transparent" ||
        format === undefined ||
        format === "png" ||
        format === "webp")
        ? value.background
        : undefined,
    outputCompression:
      capabilities.supportsOutputCompression === true &&
      (format === "jpg" || format === "webp") &&
      typeof value.outputCompression === "number" &&
      Number.isFinite(value.outputCompression)
        ? Math.max(0, Math.min(100, Math.round(value.outputCompression)))
        : undefined,
    complexity:
      capabilities.complexityLevels?.includes(value.complexity ?? "low") &&
      value.complexity
        ? value.complexity
        : undefined,
    moderation:
      value.moderation &&
      capabilities.moderationLevels?.includes(value.moderation)
        ? value.moderation
        : undefined,
    frameCount:
      format === "gif" && typeof value.frameCount === "number"
        ? Math.max(
            capabilities.gif?.frameCountRange[0] ?? 2,
            Math.min(
              capabilities.gif?.frameCountRange[1] ?? 16,
              Math.round(value.frameCount),
            ),
          )
        : undefined,
    frameDurationMs:
      format === "gif" && typeof value.frameDurationMs === "number"
        ? Math.max(
            capabilities.gif?.minFrameDurationMs ?? 20,
            Math.round(
              value.frameDurationMs /
                (capabilities.gif?.frameDurationStepMs ?? 10),
            ) * (capabilities.gif?.frameDurationStepMs ?? 10),
          )
        : undefined,
    svg:
      format === "svg" && capabilities.svg
        ? {
            ...(value.svg?.model?.trim()
              ? { model: value.svg.model.trim() }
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
