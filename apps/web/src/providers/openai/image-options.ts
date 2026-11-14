import {
  type OpenAIImageOptions,
  getOpenAIImageCapabilities,
} from "@loomic/shared";
import type { ImageModelInfo } from "../../lib/server-api";
import type { ImageSettingsValue } from "../image-options";

export function getOpenAIImageOutputSummary(
  value: ImageSettingsValue,
): string | undefined {
  const input = value.providerOptions?.openai as OpenAIImageOptions | undefined;
  if (value.outputFormat === "gif")
    return `GIF · ${value.frameCount ?? 9} 帧 · ${value.frameDurationMs ?? 200}ms`;
  if (value.outputFormat === "svg")
    return `SVG${value.svg?.model ? ` · ${value.svg.model}` : ""}`;
  return input?.size
    ? `${value.outputFormat?.toUpperCase() ?? "图片"} · ${input.size}`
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
  const format =
    outputFormat && capabilities.outputFormats.includes(outputFormat)
      ? outputFormat
      : outputFormat
        ? "png"
        : undefined;
  const stored = value.providerOptions?.openai;
  const input = (
    typeof stored === "object" && stored !== null && !Array.isArray(stored)
      ? stored
      : {}
  ) as OpenAIImageOptions;
  const openai: OpenAIImageOptions = {};
  if (input.size) openai.size = input.size;
  if (
    input.inputFidelity &&
    capabilities.inputFidelities?.includes(input.inputFidelity)
  )
    openai.inputFidelity = input.inputFidelity;

  const result: ImageSettingsValue = {
    ...value,
    ...(format ? { outputFormat: format } : { outputFormat: undefined }),
    background:
      value.background === "opaque" ||
      (value.background === "transparent" &&
        (format === undefined || format === "png" || format === "webp"))
        ? value.background
        : undefined,
    outputCompression:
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
      value.moderation === "auto" || value.moderation === "low"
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
  const { openai: _legacyOpenAI, ...otherProviderOptions } =
    value.providerOptions ?? {};
  const providerOptions = Object.keys(openai).length
    ? { ...otherProviderOptions, openai }
    : otherProviderOptions;
  const { providerOptions: _oldProviderOptions, ...commonOptions } = result;
  return {
    ...commonOptions,
    ...(Object.keys(providerOptions).length ? { providerOptions } : {}),
  };
}
