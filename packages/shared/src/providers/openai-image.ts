import { resolveOpenAIOptions } from "../models/image-catalog/options.js";
import { resolveLegacyOpenAIImageModelView } from "../models/image-catalog/registry.js";
import { calculateOpenAIModelSize } from "../models/image-catalog/resolver.js";
import type { ImageCatalogInput } from "../models/image-catalog/types.js";

export { OPENAI_CUSTOM_SIZE_BOUNDS } from "../models/image-catalog/families/gpt-image.js";
export type OpenAIImageBackground = "auto" | "opaque" | "transparent";
export type OpenAIImageComplexity = "low" | "medium" | "high";

export interface OpenAIImageOptions {
  size?: string | undefined;
  inputFidelity?: "high" | "low" | undefined;
}

export function getOpenAIImageCapabilities(model: string) {
  const { capabilities: imageCapabilities, openaiWire } =
    resolveLegacyOpenAIImageModelView(model);
  const supportsAspectRatio = openaiWire.framing === "aspect-ratio";
  return {
    supportsOutputFormat: imageCapabilities.outputFormats.length > 0,
    supportsAspectRatio,
    supportsQuality: imageCapabilities.qualities.length > 0,
    supportsGifAnimation: imageCapabilities.outputFormats.includes("gif"),
    supportsSvgOutput: imageCapabilities.outputFormats.includes("svg"),
    supportsComplexity: Boolean(imageCapabilities.complexityLevels?.length),
    supportsCustomSize: imageCapabilities.supportsCustomSize ?? false,
    qualities: [...imageCapabilities.qualities],
    resolutions: imageCapabilities.resolutions,
    ...(!supportsAspectRatio
      ? { maxInputImages: imageCapabilities.maxInputImages ?? 1 }
      : {}),
    imageInputTransport: openaiWire.inputTransport,
    inputFidelities: [...(imageCapabilities.inputFidelities ?? [])],
    imageCapabilities,
  };
}

export function resolveOpenAIImageOptions(input: ImageCatalogInput) {
  return resolveOpenAIOptions(
    input,
    resolveLegacyOpenAIImageModelView(input.model ?? ""),
    true,
  );
}

export function calculateOpenAIImageSize(input: ImageCatalogInput) {
  return calculateOpenAIModelSize(
    input,
    resolveLegacyOpenAIImageModelView(input.model ?? ""),
    true,
  );
}
