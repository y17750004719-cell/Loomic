import {
  type ImageOutputOptions,
  ZHENZHEN_IMAGE_QUALITIES,
  type ZhenzhenImageOptions,
  getZhenzhenImageCapabilities,
} from "@loomic/shared";
import type { ImageModelInfo } from "../../lib/server-api";

export function getZhenzhenImageOutputSummary(
  value: ImageOutputOptions,
  quality = "high",
) {
  const input = value.providerOptions?.zhenzhen as
    | ZhenzhenImageOptions
    | undefined;
  const label = ZHENZHEN_IMAGE_QUALITIES.find(
    ([key]) => key === (input?.quality ?? quality),
  )?.[1];
  return value.outputFormat === "gif"
    ? `GIF · ${input?.frameCount ?? 9} 帧 · ${input?.frameDurationMs ?? 200}ms`
    : `${label} · ${(value.outputFormat ?? "png").toUpperCase()}`;
}

export function normalizeZhenzhenImageOutputOptions(
  model: ImageModelInfo,
  value: ImageOutputOptions,
): ImageOutputOptions {
  const capabilities = getZhenzhenImageCapabilities(model.model ?? model.id);
  const outputFormat =
    value.outputFormat === "gif" && !capabilities.supportsGifAnimation
      ? "png"
      : value.outputFormat;
  const stored = value.providerOptions?.zhenzhen;
  const input = (
    typeof stored === "object" && stored !== null && !Array.isArray(stored)
      ? stored
      : {}
  ) as ZhenzhenImageOptions;
  const zhenzhen: ZhenzhenImageOptions = {};
  if (typeof input.size === "string" && input.size.trim())
    zhenzhen.size = input.size.trim();
  if (!capabilities.supportsOutputFormat)
    return zhenzhen.size
      ? { providerOptions: { zhenzhen: { size: zhenzhen.size } } }
      : {};
  if (
    input.quality !== undefined &&
    ZHENZHEN_IMAGE_QUALITIES.some(([key]) => key === input.quality)
  )
    zhenzhen.quality = input.quality;
  if (input.moderation === "auto" || input.moderation === "low")
    zhenzhen.moderation = input.moderation;
  if (
    input.background === "opaque" ||
    (input.background === "transparent" &&
      (outputFormat === undefined ||
        outputFormat === "png" ||
        outputFormat === "webp"))
  )
    zhenzhen.background = input.background;
  if (
    (outputFormat === "jpg" || outputFormat === "webp") &&
    typeof input.outputCompression === "number" &&
    Number.isFinite(input.outputCompression)
  )
    zhenzhen.outputCompression = Math.max(
      0,
      Math.min(100, Math.round(input.outputCompression)),
    );
  if (
    capabilities.supportsComplexity &&
    outputFormat !== "gif" &&
    (input.complexity === "low" ||
      input.complexity === "medium" ||
      input.complexity === "high")
  )
    zhenzhen.complexity = input.complexity;
  if (outputFormat === "gif") {
    if (
      typeof input.frameCount === "number" &&
      Number.isFinite(input.frameCount)
    )
      zhenzhen.frameCount = Math.max(
        2,
        Math.min(16, Math.round(input.frameCount)),
      );
    if (
      typeof input.frameDurationMs === "number" &&
      Number.isFinite(input.frameDurationMs)
    )
      zhenzhen.frameDurationMs = Math.max(
        20,
        Math.round(input.frameDurationMs / 10) * 10,
      );
  }
  return {
    ...(outputFormat ? { outputFormat } : {}),
    ...(Object.keys(zhenzhen).length ? { providerOptions: { zhenzhen } } : {}),
  };
}
