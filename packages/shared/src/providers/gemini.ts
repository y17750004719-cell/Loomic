import { IMAGE_RATIOS } from "../image-generation.js";
import {
  isNanoBanana3Model,
  isNanoBanana21Model,
} from "../models/image-catalog/families/nano-banana.js";
import {
  normalizeCatalogModelName,
  resolveImageModelView,
  resolveLegacyGeminiImageModelView,
} from "../models/image-catalog/registry.js";
import {
  calculateGeminiModelSize,
  resolveImageModelOptions,
} from "../models/image-catalog/resolver.js";
import type { ImageCatalogInput } from "../models/image-catalog/types.js";

export function isGeminiNanoBanana21(model: string): boolean {
  return isNanoBanana21Model(normalizeCatalogModelName(model));
}

export function isGeminiNanoBanana3(model: string): boolean {
  return isNanoBanana3Model(normalizeCatalogModelName(model));
}

export function getGeminiImageCapabilities(model: string) {
  const { capabilities: caps, geminiWire } = resolveImageModelView(
    model,
    "gemini",
  );
  return {
    ratios: Object.fromEntries(
      (caps.aspectRatios ?? []).map((ratio) => [
        Object.entries(IMAGE_RATIOS).find(
          ([, value]) => value === ratio,
        )?.[0] ?? ratio,
        ratio,
      ]),
    ),
    resolutions: [...caps.resolutions],
    maxInputImages: caps.maxInputImages ?? 14,
    supportsImageSize: geminiWire.supportsImageSize,
    ...(caps.transparentBackground
      ? { supportsTransparentBackground: true as const }
      : {}),
    ...(caps.svg ? { supportsSvgLayering: true as const } : {}),
    ...(caps.nativeUpscale ? { supportsNativeUpscale: true as const } : {}),
    defaultResolution: caps.defaultResolution,
    ...(caps.thinkingLevels
      ? {
          thinkingLevels: caps.thinkingLevels,
          defaultThinkingLevel: caps.defaultThinkingLevel,
        }
      : {}),
  };
}

export function resolveGeminiImageOptions(
  input: Omit<ImageCatalogInput, "aspectRatioMode">,
) {
  return resolveImageModelOptions(input, "gemini");
}

export function calculateGeminiImageSize(
  input: Omit<ImageCatalogInput, "aspectRatioMode" | "task">,
) {
  return calculateGeminiModelSize(
    input,
    resolveLegacyGeminiImageModelView(input.model ?? ""),
  );
}

export { getGeminiThinkingConfig } from "./thinking.js";
