import { z } from "zod";

export const imagePreferenceParamsSchema = z.object({
  aspectRatio: z.string().min(1).optional(),
  resolution: z.string().min(1).optional(),
  quality: z.string().min(1).optional(),
  thinkingLevel: z.enum(["minimal", "medium", "high"]).optional(),
  outputFormat: z.enum(["png", "jpg", "webp", "gif", "svg"]).optional(),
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
});

export const videoPreferenceParamsSchema = z.object({
  aspectRatio: z.string().min(1).optional(),
  resolution: z.string().min(1).optional(),
  duration: z.number().int().min(1).max(600).optional(),
  enableAudio: z.boolean().optional(),
  providerOptions: z.record(z.record(z.unknown())).optional(),
});

const preferenceFields = {
  mode: z.enum(["auto", "manual"]),
  models: z.array(z.string().min(1)).transform((models) => models.slice(0, 1)),
};
export const imageGenerationPreferenceSchema = z.object({
  ...preferenceFields,
  params: imagePreferenceParamsSchema.optional(),
});
export const videoGenerationPreferenceSchema = z.object({
  ...preferenceFields,
  params: videoPreferenceParamsSchema.optional(),
});
export type ImageGenerationPreference = z.infer<
  typeof imageGenerationPreferenceSchema
>;
export type VideoGenerationPreference = z.infer<
  typeof videoGenerationPreferenceSchema
>;
export type ImagePreferenceParams = z.infer<typeof imagePreferenceParamsSchema>;
export type VideoPreferenceParams = z.infer<typeof videoPreferenceParamsSchema>;

function readStoredPreference(raw: string | null): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function parseStoredImagePreference(
  raw: string | null,
): ImageGenerationPreference | undefined {
  const result = imageGenerationPreferenceSchema.safeParse(
    readStoredPreference(raw),
  );
  return result.success ? result.data : undefined;
}

export function parseStoredVideoPreference(
  raw: string | null,
): VideoGenerationPreference | undefined {
  const result = videoGenerationPreferenceSchema.safeParse(
    readStoredPreference(raw),
  );
  return result.success ? result.data : undefined;
}
