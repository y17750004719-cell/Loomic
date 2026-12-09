import type { ImageModelCapabilities } from "../image-generation.js";
import { getGeminiImageCapabilities, isGeminiNanoBanana3 } from "./gemini.js";

function isNanoBananaModelName(native: string): boolean {
  return (
    /(?:^|[/_-])nano[-_ ]banana(?:$|[/_.-])/.test(native) ||
    /^gemini-[^/]+-image(?:-preview)?$/.test(native)
  );
}

/** OpenAI Images-compatible Nano models declare only their verified shared behavior. */
export function getNanoBananaCapabilities(
  model: string,
): ImageModelCapabilities | undefined {
  const native = model.trim().toLowerCase().split(/[/:]/).at(-1)?.trim() ?? "";
  if (isGeminiNanoBanana3(native))
    return {
      outputFormats: [],
      qualities: [],
      resolutions: ["1k", "2k", "4k", "8k", "auto"],
      defaultResolution: "auto",
      requestFields: ["aspect_ratio", "image_size"],
      inputModes: ["text-to-image", "image-to-image"],
      maxInputImages: 14,
      maxOutputs: 1,
      aspectRatios: Object.values(getGeminiImageCapabilities(native).ratios),
    };
  if (!isNanoBananaModelName(native)) return undefined;
  const supportsImageSize =
    native === "nano-banana-pro" ||
    /^(?:gemini-)?nano[-_ ]banana[-_ ]2\.1$/.test(native);
  return {
    outputFormats: [],
    qualities: ["auto", "low", "medium", "high"],
    resolutions: supportsImageSize ? ["1k", "2k", "4k", "auto"] : ["auto"],
    ...(supportsImageSize ? { defaultResolution: "auto" } : {}),
    requestFields: supportsImageSize
      ? ["aspect_ratio", "quality", "image_size"]
      : ["aspect_ratio", "quality"],
    inputModes: ["text-to-image", "image-to-image"],
    maxInputImages: 14,
    maxOutputs: 1,
    aspectRatios: Object.values(getGeminiImageCapabilities(native).ratios),
  };
}

export function isOpenAINanoBananaModel(model: string): boolean {
  return getNanoBananaCapabilities(model) !== undefined;
}
