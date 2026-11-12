import { z } from "zod";

export const imageArtifactSchema = z.object({
  type: z.literal("image"),
  assetId: z.string().min(1).optional(),
  title: z.string().optional(),
  url: z.string(),
  mimeType: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  jobId: z.string().optional(),
  canvasElementId: z.string().optional(),
  canvasNodeId: z.string().optional(),
  canvasInsertError: z.string().optional(),
});

export const videoArtifactSchema = z.object({
  type: z.literal("video"),
  canvasElementId: z.string().optional(),
  assetId: z.string().min(1).optional(),
  canvasNodeId: z.string().optional(),
  canvasInsertError: z.string().optional(),
  title: z.string().optional(),
  url: z.string(),
  mimeType: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  durationSeconds: z.number().optional(),
  jobId: z.string().optional(),
});

export const toolArtifactSchema = z.discriminatedUnion("type", [
  imageArtifactSchema,
  videoArtifactSchema,
]);

export type ImageArtifact = z.infer<typeof imageArtifactSchema>;
export type VideoArtifact = z.infer<typeof videoArtifactSchema>;
export type ToolArtifact = z.infer<typeof toolArtifactSchema>;
