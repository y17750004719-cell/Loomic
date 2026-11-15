import {
  type ImageGenerationOptions,
  calculateImageSize,
  normalizeLegacyImageOutputOptions,
  resolveImageOptions,
} from "@loomic/shared";
import { z } from "zod";
import {
  imageProviderOptionsSchema,
  validateImageProviderOptions,
} from "./providers/image-options.js";
export type { ImageOutputOptions } from "@loomic/shared";

export const imageGenerationFields = {
  apiVersion: z
    .literal("v2")
    .optional()
    .describe("Separates resolution from sampling quality."),
  ratio: z
    .enum([
      "square",
      "portrait",
      "landscape",
      "portrait43",
      "landscape43",
      "story",
      "wide",
      "ultrawide",
      "ultratall",
      "custom",
    ])
    .optional()
    .describe(
      "Aspect ratio preset. Defaults to square. Use custom with customRatio for another ratio.",
    ),
  resolution: z
    .enum(["1k", "2k", "4k", "auto"])
    .optional()
    .describe(
      "Output resolution, independent of quality. Static images default to 2k, except Nano Banana 2.1 which defaults to 1k; GIF animations default to auto. Use a fixed GIF resolution only when the user explicitly requests it. If it conflicts with the frame count, explain the limitation and proposed adjustment before changing user-specified parameters; ask the user when the dimensions are a hard requirement.",
    ),
  quality: z
    .enum(["auto", "low", "medium", "high", "xhigh", "max"])
    .default("high")
    .describe(
      "Sampling quality, independent of resolution. Defaults to high. Use another value only when requested. Providers without a sampling control ignore this field.",
    ),
  thinkingLevel: z
    .enum(["minimal", "medium", "high"])
    .optional()
    .describe("Gemini Nano Banana 2.1 thinking level; defaults to medium."),
  customRatio: z
    .string()
    .optional()
    .describe("Required for ratio=custom, e.g. 16:9 or 1.78."),
};

export const imageOutputFields = {
  outputFormat: z.enum(["png", "jpg", "webp", "gif", "svg"]).optional(),
  n: z.number().int().min(1).max(10).optional(),
  background: z.enum(["auto", "opaque", "transparent"]).optional(),
  outputCompression: z.number().int().min(0).max(100).optional(),
  complexity: z.enum(["low", "medium", "high"]).optional(),
  moderation: z.enum(["auto", "low"]).optional(),
  frameCount: z.number().int().min(2).max(16).optional(),
  frameDurationMs: z.number().int().min(20).optional(),
  svg: z
    .object({
      model: z.string().min(1).optional(),
      reasoning: z
        .object({
          effort: z
            .enum(["none", "minimal", "low", "medium", "high", "xhigh", "max"])
            .optional(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .optional(),
  providerOptions: imageProviderOptionsSchema.optional(),
};

export const validateImageOutputOptions = validateImageProviderOptions;
export const imageOutputOptionsSchema = z.preprocess(
  normalizeLegacyImageOutputOptions,
  z.object(imageOutputFields).superRefine(validateImageOutputOptions),
);

export function validateImageOptions(
  options: ImageGenerationOptions,
  context: z.RefinementCtx,
) {
  try {
    const resolved = resolveImageOptions(options);
    calculateImageSize(
      resolved.ratio,
      resolved.resolution,
      resolved.customRatio,
    );
  } catch (error) {
    context.addIssue({
      code: "custom",
      message: error instanceof Error ? error.message : "Invalid image options",
    });
  }
}

export const imageOptionsSchema = z
  .object({
    ...imageGenerationFields,
    outputFormat: imageOutputFields.outputFormat,
  })
  .superRefine(validateImageOptions)
  .transform(({ outputFormat, ...options }) => ({
    ...options,
    resolution: resolveImageOptions({ ...options, outputFormat }).resolution,
  }));
