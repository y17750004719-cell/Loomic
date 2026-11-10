import { normalizeLegacyOpenAIImageOptions } from "./openai-image.js";
import { normalizeLegacyZhenzhenImageOptions } from "./zhenzhen-image.js";

export function normalizeLegacyImageOutputOptions(value: unknown): unknown {
  return normalizeLegacyZhenzhenImageOptions(
    normalizeLegacyOpenAIImageOptions(value),
  );
}

export function normalizeLegacyImageJobOptions(value: unknown): unknown {
  return normalizeLegacyZhenzhenImageOptions(
    normalizeLegacyOpenAIImageOptions(value, true),
    true,
  );
}
