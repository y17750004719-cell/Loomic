import type { ImageOutputOptions } from "@loomic/shared";
import type { ImageModelInfo } from "../lib/server-api";
import {
  getOpenAIImageOutputSummary,
  normalizeOpenAIImageOutputOptions,
} from "./openai/image-options";

export function getImageOutputSummary(
  model: ImageModelInfo | undefined,
  value: ImageOutputOptions,
): string | undefined {
  return model?.optionsProvider === "openai"
    ? getOpenAIImageOutputSummary(value)
    : undefined;
}

export function normalizeImageOutputOptionsForModel(
  model: ImageModelInfo | undefined,
  value: ImageOutputOptions,
): ImageOutputOptions {
  if (!model?.supportsOutputFormat) return {};
  if (model.optionsProvider === "openai")
    return normalizeOpenAIImageOutputOptions(model, value);
  return {
    outputFormat:
      value.outputFormat === "gif" && !model.supportsGifAnimation
        ? "png"
        : value.outputFormat,
  };
}
