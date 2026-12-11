import { resolveLegacyOpenAIImageModelView } from "../models/image-catalog/registry.js";

/** OpenAI Images-compatible Nano models declare only their verified shared behavior. */
export function getNanoBananaCapabilities(model: string) {
  const { capabilities, profile } = resolveLegacyOpenAIImageModelView(model);
  if (profile.family === "nano-banana") return capabilities;
}

export function isOpenAINanoBananaModel(model: string): boolean {
  return getNanoBananaCapabilities(model) !== undefined;
}
