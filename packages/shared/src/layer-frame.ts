import { z } from "zod";
import { imageEraseRequestSchema } from "./image-erase.js";
import type { ImageModelCapabilities } from "./image-generation.js";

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

export const layerDecompositionOptionsSchema = z
  .object({
    numLayers: z.number().int().min(2).max(MAX_LAYERS_PER_FRAME).optional(),
    layers: z
      .array(z.string().trim().min(1).max(500))
      .min(2)
      .max(MAX_LAYERS_PER_FRAME)
      .optional(),
    resolution: z.string().trim().min(1).max(16).optional(),
    aspectRatio: z.string().trim().min(1).max(16).optional(),
    seed: z.number().int().min(0).max(2_147_483_647).optional(),
  })
  .strict()
  .refine(
    ({ numLayers, layers }) =>
      numLayers === undefined ||
      layers === undefined ||
      numLayers === layers.length,
    "图层数量必须与逐层描述条数一致。",
  );

export type LayerDecompositionOptions = z.infer<
  typeof layerDecompositionOptionsSchema
>;

export const layerDecompositionRequestSchema = imageEraseRequestSchema
  .omit({ selectionAssetId: true })
  .extend({
    nodeId: z.string().min(1).max(512),
    note: z.string().trim().max(10_000).default(""),
    options: layerDecompositionOptionsSchema.optional(),
  });

export function validateLayerDecompositionRequestForCapabilities(
  input: { note: string; options?: LayerDecompositionOptions | undefined },
  caps?: Pick<ImageModelCapabilities, "layerDecompositionOptions">,
): string | undefined {
  const supported = caps?.layerDecompositionOptions;
  const maxPromptLength = supported?.maxPromptLength ?? 2000;
  if (input.note.trim().length > maxPromptLength)
    return `拆分说明最多 ${maxPromptLength} 字符。`;
  if (!input.options) return;
  if (!supported) return "当前模型不支持拆图层进阶选项。";

  const { numLayers, layers, resolution, aspectRatio, seed } = input.options;
  if (layers && !supported.supportsNamedLayers)
    return "当前模型不支持逐层描述。";
  const count = numLayers ?? layers?.length;
  const range = supported.numLayersRange;
  if (numLayers !== undefined && !range) return "当前模型不支持设置图层数量。";
  if (count !== undefined && range && (count < range[0] || count > range[1]))
    return `图层数量必须在 ${range[0]} 到 ${range[1]} 之间。`;
  const maxDescription = supported.maxLayerDescriptionLength ?? 500;
  if (layers?.some((layer) => layer.trim().length > maxDescription))
    return `每层描述最多 ${maxDescription} 字符。`;
  if (resolution !== undefined && !supported.resolutions?.includes(resolution))
    return "当前模型不支持所选清晰度。";
  if (
    aspectRatio !== undefined &&
    !supported.aspectRatios?.includes(aspectRatio)
  )
    return "当前模型不支持所选比例。";
  if (seed !== undefined && !supported.supportsSeed)
    return "当前模型不支持随机种子。";
}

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
