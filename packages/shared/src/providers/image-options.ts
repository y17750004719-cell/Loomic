import { normalizeLegacyOpenAIImageOptions } from "./openai-image.js";
export function normalizeLegacyImageOutputOptions(value: unknown) {
  return normalizeLegacyOpenAIImageOptions(value);
}
export function normalizeLegacyImageJobOptions(value: unknown) {
  return normalizeLegacyOpenAIImageOptions(value, true);
}
