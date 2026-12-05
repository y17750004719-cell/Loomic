import { z } from "zod";
import { imageEraseRequestSchema } from "./image-erase.js";

export const MAX_LAYERS_PER_FRAME = 50;
export const MAX_LAYER_FRAME_EDGE = 4096;

const pixelDimension = z.number().int().positive().max(MAX_LAYER_FRAME_EDGE);

export const layerFrameItemSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(64),
  description: z.string().max(500).optional(),
  assetId: z.string().uuid(),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  naturalWidth: z.number().int().positive(),
  naturalHeight: z.number().int().positive(),
  zIndex: z.number().int(),
  visible: z.boolean().default(true),
  locked: z.boolean().default(false),
});

export type LayerFrameItem = z.infer<typeof layerFrameItemSchema>;

export const layerDecompositionRequestSchema = imageEraseRequestSchema
  .omit({ selectionAssetId: true, note: true })
  .extend({ nodeId: z.string().min(1).max(512) });

export const layerCompositeRequestSchema = z.object({
  canvasWidth: pixelDimension,
  canvasHeight: pixelDimension,
  layers: z.array(layerFrameItemSchema).max(MAX_LAYERS_PER_FRAME),
});

export const layerCompositeResponseSchema = z.object({
  assetId: z.string().uuid(),
  width: pixelDimension,
  height: pixelDimension,
  mimeType: z.literal("image/png"),
  signature: z.string(),
});

export const layerDecompositionJobResultSchema =
  layerCompositeRequestSchema.extend({
    composite_asset_id: z.string().uuid(),
    composite_signature: z.string(),
  });

type LayerComposition = {
  canvasWidth?: number | undefined;
  canvasHeight?: number | undefined;
  layers?: readonly LayerFrameItem[] | undefined;
};

export function computeLayerCompositionSignature(
  input: LayerComposition,
): string {
  const layers = (input.layers ?? [])
    .filter((layer) => layer.visible !== false)
    .sort((a, b) => a.zIndex - b.zIndex);
  if (!input.canvasWidth || !input.canvasHeight || !layers.length)
    return "empty";
  const parts = layers.map(({ assetId, x, y, width, height }) =>
    [assetId, x, y, width, height].join(","),
  );
  return `${input.canvasWidth}x${input.canvasHeight}|${parts.join(";")}`;
}

export function isLayerFrameCompositeFresh(
  data: LayerComposition & {
    assetId?: string | undefined;
    compositeSignature?: string | undefined;
  },
): boolean {
  const signature = computeLayerCompositionSignature(data);
  return (
    signature !== "empty" &&
    Boolean(data.assetId) &&
    data.compositeSignature === signature
  );
}
