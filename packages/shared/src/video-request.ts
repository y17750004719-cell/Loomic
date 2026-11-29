import { z } from "zod";

export const canonicalVideoRequestSchema = z.object({
  prompt: z.string(),
  model: z.string().min(1).optional(),
  duration: z.number().int().optional(),
  resolution: z.string().min(1).optional(),
  aspectRatio: z.string().min(1).optional(),
  inputImages: z.array(z.string()).optional(),
  keyframes: z
    .array(z.object({ frame: z.number().min(0), image: z.string() }))
    .max(5)
    .optional(),
  inputVideo: z.string().optional(),
  enableAudio: z.boolean().optional(),
  providerOptions: z.record(z.unknown()).optional(),
});

export type CanonicalVideoRequest = z.infer<typeof canonicalVideoRequestSchema>;
