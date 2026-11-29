import { z } from "zod";
import {
  IMAGE_RATIOS,
  type ImageGenerationOptions,
  type ImageOutputOptions,
  parseImageRatio,
} from "./image-generation.js";

const SIZE_RE = /^[1-9]\d{1,4}x[1-9]\d{1,4}$/;

export function normalizeCanonicalAspectRatio(value: string): string {
  const ratio = Object.hasOwn(IMAGE_RATIOS, value)
    ? IMAGE_RATIOS[value as keyof typeof IMAGE_RATIOS]
    : value.trim();
  parseImageRatio(ratio);
  return ratio;
}

export function matchImageRatioPreset(
  value: string,
): keyof typeof IMAGE_RATIOS | undefined {
  const ratio = normalizeCanonicalAspectRatio(value);
  return (Object.keys(IMAGE_RATIOS) as (keyof typeof IMAGE_RATIOS)[]).find(
    (key) => parseImageRatio(IMAGE_RATIOS[key]) === parseImageRatio(ratio),
  );
}

const providerAspectRatioMode = z.literal("provider").optional();

const canonicalFields = {
  aspectRatioMode: providerAspectRatioMode,
  aspectRatio: z.string().optional(),
  resolution: z.string().optional(),
  size: z.string().regex(SIZE_RE).optional(),
  inputFidelity: z.enum(["high", "low"]).optional(),
  quality: z.string().optional(),
  thinkingLevel: z.enum(["minimal", "medium", "high"]).optional(),
  outputFormat: z.enum(["png", "jpg", "webp", "gif", "svg"]).optional(),
  n: z.number().int().min(1).max(10).optional(),
  background: z.enum(["auto", "opaque", "transparent"]).optional(),
  outputCompression: z.number().int().min(0).max(100).optional(),
  complexity: z.enum(["low", "medium", "high"]).optional(),
  moderation: z.enum(["auto", "low"]).optional(),
  frameCount: z.number().int().min(2).max(16).optional(),
  frameDurationMs: z.number().int().min(20).optional(),
  svg: z.unknown().optional(),
  inputImages: z.array(z.string()).max(16).optional(),
};

export const canonicalImageRequestSchema = z
  .object(canonicalFields)
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.aspectRatioMode &&
      (value.aspectRatio !== undefined || value.size !== undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["aspectRatioMode"],
        message:
          "Provider framing cannot be combined with a fixed aspect ratio or size.",
      });
    }
    if (value.aspectRatio !== undefined) {
      try {
        normalizeCanonicalAspectRatio(value.aspectRatio);
      } catch (error) {
        ctx.addIssue({
          code: "custom",
          path: ["aspectRatio"],
          message:
            error instanceof Error ? error.message : "Invalid aspect ratio",
        });
      }
    }
  });
export type CanonicalImageRequest = z.infer<
  typeof canonicalImageRequestSchema
> &
  Pick<ImageGenerationOptions & ImageOutputOptions, never>;

export const canonicalImageJobFields = {
  aspect_ratio_mode: providerAspectRatioMode,
  aspect_ratio: z.string().optional(),
  resolution: z.string().optional(),
  size: z.string().regex(SIZE_RE).optional(),
  input_fidelity: z.enum(["high", "low"]).optional(),
};

export const imageSizeSchema = z.string().regex(SIZE_RE);
