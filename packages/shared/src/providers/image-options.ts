import { normalizeLegacyOpenAIImageOptions } from "./openai-image.js";

export function normalizeLegacyImageOutputOptions(value: unknown): unknown {
  return normalizeLegacyOpenAIImageOptions(value);
}

export function normalizeLegacyImageJobOptions(value: unknown): unknown {
  return normalizeLegacyOpenAIImageOptions(value, true);
}
