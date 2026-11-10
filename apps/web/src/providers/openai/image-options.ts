import {
  type ImageOutputOptions,
  type OpenAIImageOptions,
  getOpenAIImageCapabilities,
} from "@loomic/shared";
import type { ImageModelInfo } from "../../lib/server-api";

export function getOpenAIImageOutputSummary(
  value: ImageOutputOptions,
): string | undefined {
  const input = value.providerOptions?.openai as OpenAIImageOptions | undefined;
  return value.outputFormat === "gif"
    ? `GIF · ${input?.frameCount ?? 9} 帧 · ${input?.frameDurationMs ?? 200}ms`
    : input?.size
      ? `${value.outputFormat?.toUpperCase() ?? "图片"} · ${input.size}`
      : undefined;
}

export function normalizeOpenAIImageOutputOptions(
  model: ImageModelInfo,
  value: ImageOutputOptions,
): ImageOutputOptions {
  const capabilities = getOpenAIImageCapabilities(
    model.capabilityModel ?? model.model ?? model.id,
  );
  const outputFormat =
    value.outputFormat === "gif" && !capabilities.supportsGifAnimation
      ? "png"
      : value.outputFormat;
  const stored = value.providerOptions?.openai;
  const input = (
    typeof stored === "object" && stored !== null && !Array.isArray(stored)
      ? stored
      : {}
  ) as OpenAIImageOptions;
  const openai: OpenAIImageOptions = {};
  if (
    input.background === "opaque" ||
    (input.background === "transparent" &&
      (outputFormat === undefined ||
        outputFormat === "png" ||
        outputFormat === "webp"))
  )
    openai.background = input.background;
  if (
    (outputFormat === "jpg" || outputFormat === "webp") &&
    typeof input.outputCompression === "number" &&
    Number.isFinite(input.outputCompression) &&
    input.outputCompression !== 100
  )
    openai.outputCompression = Math.max(
      0,
      Math.min(100, Math.round(input.outputCompression)),
    );
  if (
    capabilities.supportsComplexity &&
    (input.complexity === "low" || input.complexity === "medium")
  )
    openai.complexity = input.complexity;
  if (input.size) openai.size = input.size;
  if (input.moderation === "low") openai.moderation = input.moderation;
  if (
    input.inputFidelity &&
    capabilities.inputFidelities.includes(input.inputFidelity)
  )
    openai.inputFidelity = input.inputFidelity;
  if (outputFormat === "gif") {
    if (
      typeof input.frameCount === "number" &&
      Number.isFinite(input.frameCount)
    )
      openai.frameCount = Math.max(
        2,
        Math.min(16, Math.round(input.frameCount)),
      );
    if (
      typeof input.frameDurationMs === "number" &&
      Number.isFinite(input.frameDurationMs)
    )
      openai.frameDurationMs = Math.max(
        20,
        Math.min(2000, Math.round(input.frameDurationMs / 10) * 10),
      );
  }
  return {
    ...(outputFormat ? { outputFormat } : {}),
    ...(Object.keys(openai).length ? { providerOptions: { openai } } : {}),
  };
}
