import {
  calculateOpenAIImageSize,
  getOpenAIImageCapabilities,
  isZhenzhenImageModel,
  resolveGeminiImageOptions,
  resolveOpenAIImageOptions,
} from "@loomic/shared";
import type {
  ImageGenerationOptions,
  ImageOutputOptions,
} from "@loomic/shared";
import { z } from "zod";
import {
  zhenzhenImageOptionsSchema,
  zhenzhenImageRequestSchema,
} from "../providers/zhenzhen/zhenzhen-image-options.js";
import {
  imageGenerationFields,
  imageOptionsSchema,
  imageOutputFields,
  imageOutputOptionsSchema,
} from "./image-options.js";
import { openAIImageOptionsSchema } from "./providers/openai-image-options.js";
import { getAvailableImageModels } from "./providers/registry.js";
type ImageRequest = ImageGenerationOptions &
  ImageOutputOptions & {
    model?: string | undefined;
    inputImages?: string[] | undefined;
  };

// Transport fields describe the tool contract; the selected provider validates values.
export const imageRequestFields = {
  apiVersion: imageGenerationFields.apiVersion,
  ratio: z
    .string()
    .optional()
    .describe(
      "Aspect ratio preset or provider-native ratio. Defaults to square; use custom with customRatio. Gemini and ZHENZHEN also accept model-supported native ratios such as 5:4.",
    ),
  customRatio: imageGenerationFields.customRatio,
  resolution: z
    .string()
    .optional()
    .describe(
      `${imageGenerationFields.resolution.description} Gemini 3.1 Flash Image and ZHENZHEN Nano Banana 2 also accept 0.5k; Nano Banana Flash/Lite use 1k.`,
    ),
  quality: z
    .string()
    .optional()
    .describe(
      "Sampling quality defaults to high. Common: auto/low/medium/high. GPT Image 2.5/2.6 Sunburst/Flare and ZHENZHEN support xhigh/max. Use only model-supported values.",
    ),
  thinkingLevel: z
    .enum(["minimal", "medium", "high"])
    .optional()
    .describe("Gemini Nano Banana 2.1 thinking level; defaults to medium."),
  ...imageOutputFields,
  providerOptions: z
    .object({
      openai: openAIImageOptionsSchema.optional(),
      zhenzhen: zhenzhenImageOptionsSchema.optional(),
    })
    .strict()
    .optional()
    .describe(
      "Provider-owned options: openai for custom OpenAI connections; zhenzhen for the ZHENZHEN built-in provider (including native size).",
    ),
};

export function parseImageRequestOptions(
  input: ImageRequest,
): ImageGenerationOptions & ImageOutputOptions {
  if (isZhenzhenImageModel(input.model))
    return zhenzhenImageRequestSchema.parse(input);
  const model = getAvailableImageModels().find(
    (item) => item.id === input.model,
  );
  const ruleInput = {
    ...input,
    model: model?.capabilityModel ?? model?.model ?? input.model,
  };
  if (model?.optionsProvider === "gemini") {
    if (input.providerOptions && Object.keys(input.providerOptions).length)
      throw new Error(
        "Gemini image models do not accept OpenAI provider options.",
      );
    if (input.outputFormat && input.outputFormat !== "png")
      throw new Error(
        "This Gemini generateContent route does not support selecting this output format.",
      );
    return {
      ...resolveGeminiImageOptions(ruleInput),
      ...(input.outputFormat ? { outputFormat: input.outputFormat } : {}),
    };
  }
  if (
    model?.optionsProvider === "openai" ||
    getOpenAIImageCapabilities(ruleInput.model ?? "").supportsOutputFormat
  ) {
    calculateOpenAIImageSize(ruleInput);
    return {
      ...resolveOpenAIImageOptions(ruleInput),
      ...imageOutputOptionsSchema.parse(input),
    };
  }
  return {
    ...imageOptionsSchema.parse(input),
    ...imageOutputOptionsSchema.parse(input),
  };
}

export function validateImageRequestOptions(
  input: ImageRequest,
  context: z.RefinementCtx,
) {
  try {
    parseImageRequestOptions(input);
  } catch (error) {
    if (error instanceof z.ZodError)
      for (const issue of error.issues) context.addIssue({ ...issue });
    else
      context.addIssue({
        code: "custom",
        message:
          error instanceof Error ? error.message : "Invalid image options",
      });
  }
}
