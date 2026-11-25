import { z } from "zod";

import type { ImageModelCapabilities } from "./image-generation.js";

type ImageToolModel = {
  id: string;
  providerId?: string;
  connectionId?: string;
  model?: string;
  imageCapabilities?: ImageModelCapabilities;
};

export function imageEraseBindingFor(model: ImageToolModel) {
  if (model.imageCapabilities?.regionEdit) return imageToolConnection(model);
}

export function imageToolModelBindingFor(
  model: ImageToolModel,
  operation: RegionEditOperation | "cutout",
) {
  if (operation !== "cutout") return imageEraseBindingFor(model);
  const capabilities = model.imageCapabilities;
  if (
    capabilities?.transparentBackground &&
    capabilities.inputModes.includes("image-to-image") &&
    capabilities.outputFormats.includes("png")
  )
    return imageToolConnection(model);
}

function imageToolConnection(model: ImageToolModel) {
  if (!model.providerId || !model.connectionId || !model.model) return;
  const connectionId = `${model.providerId}/${model.connectionId}`;
  if (model.id === `${connectionId}:${model.model}`)
    return { connectionId, modelId: model.model };
}

export const imageEraseBindingSchema = z.object({
  connectionId: z.string().min(1).max(256),
  modelId: z.string().min(1).max(256),
});

export const imageEraseRequestSchema = z
  .object({
    canvasId: z.string().uuid(),
    sourceNodeId: z.string().min(1).max(512),
    imageAssetId: z.string().uuid(),
    selectionAssetId: z.string().uuid(),
    binding: imageEraseBindingSchema,
    note: z.string().trim().max(2000).default(""),
    requestId: z.string().uuid(),
  })
  .strict();

const regionEditOperationSchema = z.enum(["erase", "repaint"]);
export type RegionEditOperation = z.infer<typeof regionEditOperationSchema>;

export const imageRegionEditRequestSchema = imageEraseRequestSchema.extend({
  operation: regionEditOperationSchema,
});
export const storedImageRegionEditRequestSchema =
  imageRegionEditRequestSchema.extend({
    operation: regionEditOperationSchema.default("erase"),
  });
export type ImageRegionEditRequest = z.infer<
  typeof imageRegionEditRequestSchema
>;

const imageCutoutRequestSchema = imageEraseRequestSchema
  .omit({ selectionAssetId: true })
  .extend({
    operation: z.literal("cutout"),
  });
export const imageToolRequestSchema = z.union([
  imageRegionEditRequestSchema,
  imageCutoutRequestSchema,
]);
export const storedImageToolRequestSchema = z.union([
  storedImageRegionEditRequestSchema,
  imageCutoutRequestSchema,
]);
export type ImageToolRequest = z.infer<typeof imageToolRequestSchema>;
