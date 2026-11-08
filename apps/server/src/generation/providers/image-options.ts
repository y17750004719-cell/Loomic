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

export const validateImageProviderOptions = validateOpenAIImageOutputOptions;
