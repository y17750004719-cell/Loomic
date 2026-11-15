import type { ImageModelCapabilities } from "../image-generation.js";

function isNanoBananaModelName(model: string): boolean {
  const native = model.trim().toLowerCase().split(/[/:]/).at(-1) ?? "";
  return (
    /(?:^|[/_-])nano[-_ ]banana(?:$|[/_.-])/.test(native) ||
    /^gemini-[^/]+-image(?:-preview)?$/.test(native)
  );
}

/** OpenAI Images-compatible Nano models declare only their verified shared behavior. */
export function getNanoBananaCapabilities(
  model: string,
): ImageModelCapabilities | undefined {
  if (!isNanoBananaModelName(model)) return undefined;
  return {
    outputFormats: [],
    qualities: ["auto", "low", "medium", "high"],
    resolutions: ["auto"],
    requestFields: ["aspect_ratio", "quality"],
    inputModes: ["text-to-image", "image-to-image"],
    maxOutputs: 1,
  };
}

export function isOpenAINanoBananaModel(model: string): boolean {
  return getNanoBananaCapabilities(model) !== undefined;
}
