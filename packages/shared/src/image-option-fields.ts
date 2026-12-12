import { z } from "zod";

export const IMAGE_THINKING_LEVELS = ["minimal", "medium", "high"] as const;
export const IMAGE_INPUT_FIDELITIES = ["high", "low"] as const;
export const IMAGE_OUTPUT_FORMATS = [
  "png",
  "jpg",
  "webp",
  "gif",
  "svg",
] as const;
export const IMAGE_BACKGROUNDS = ["auto", "opaque", "transparent"] as const;
export const IMAGE_COMPLEXITY_LEVELS = ["low", "medium", "high"] as const;
export const IMAGE_MODERATION_LEVELS = ["auto", "low"] as const;
export const IMAGE_SVG_REASONING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
export const EXACT_IMAGE_SIZE_PATTERN = /^[1-9]\d{1,4}x[1-9]\d{1,4}$/;

export const imageThinkingLevelField = z.enum(IMAGE_THINKING_LEVELS).optional();
export const imageExactSizeFields = {
  size: z.string().regex(EXACT_IMAGE_SIZE_PATTERN).optional(),
  inputFidelity: z.enum(IMAGE_INPUT_FIDELITIES).optional(),
};
export const imageOutputFormatField = z.enum(IMAGE_OUTPUT_FORMATS).optional();
export const imageOutputCountField = z.number().int().min(1).max(10).optional();
export const imageOutputFields = {
  background: z.enum(IMAGE_BACKGROUNDS).optional(),
  outputCompression: z.number().int().min(0).max(100).optional(),
  complexity: z.enum(IMAGE_COMPLEXITY_LEVELS).optional(),
  moderation: z.enum(IMAGE_MODERATION_LEVELS).optional(),
  frameCount: z.number().int().min(2).max(16).optional(),
  frameDurationMs: z.number().int().min(20).optional(),
  svg: z
    .object({
      model: z.string().min(1).optional(),
      reasoning: z
        .object({
          effort: z.enum(IMAGE_SVG_REASONING_EFFORTS).optional(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .optional(),
};
