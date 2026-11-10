import type { ImageOutputOptions } from "@loomic/shared";
import { z } from "zod";
import {
  openAIImageOptionsSchema,
  validateOpenAIImageOutputOptions,
} from "./openai-image-options.js";

export const imageProviderOptionsSchema = z
  .object({
    openai: openAIImageOptionsSchema.optional(),
  })
  .strict();

export function validateImageProviderOptions(
  options: ImageOutputOptions,
  context: z.RefinementCtx,
) {
  validateOpenAIImageOutputOptions(options, context);
}
