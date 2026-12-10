import { MAX_LAYERS_PER_FRAME } from "@loomic/shared";
import type OpenAI from "openai";
import { z } from "zod";
import { GenerationError } from "../utils.js";

export interface LayerDecompositionProviderParams {
  numLayers?: number | undefined;
  layers?: readonly string[] | undefined;
  resolution?: string | undefined;
  aspectRatio?: string | undefined;
  seed?: number | undefined;
  model: string;
  image: string;
  prompt?: string | undefined;
}

const coordinate = z.union([
  z.number().finite(),
  z.string().trim().min(1).transform(Number).pipe(z.number().finite()),
]);
const bounds = z.tuple([coordinate, coordinate, coordinate, coordinate]);
const normalizedBounds = bounds.transform(
  ([x1, y1, x2, y2]): [number, number, number, number] | undefined => {
    if (x1 < 0 || y1 < 0 || x2 <= x1 || y2 <= y1 || x2 > 1000 || y2 > 1000)
      return undefined;
    const scale = x2 <= 1 && y2 <= 1 ? 1 : 1000;
    return [x1 / scale, y1 / scale, x2 / scale, y2 / scale];
  },
);
const layerSchema = z.object({
  url: z.string().min(1).optional(),
  b64_json: z.string().min(1).optional(),
  z_index: z.number().int().optional(),
  zindex: z.number().int().optional(),
  name: z.string().optional(),
  size: z.string().optional(),
  output_format: z.string().optional(),
  outputType: z.string().optional(),
  description: z.string().optional(),
  bounding_box: z.unknown(),
  boundingBox: z.unknown(),
});

export function parseDecomposedLayersResponse(
  response: unknown,
  provider: string,
) {
  const result = z
    .object({ data: z.array(z.unknown()).optional() })
    .safeParse(response);
  if (!result.success)
    throw new GenerationError(
      provider,
      "invalid_output",
      "模型返回了无法识别的图层数据。",
    );
  const layers = result.data.data ?? [];
  if (!layers.length)
    throw new GenerationError(
      provider,
      "no_output",
      "拆图层未返回任何图层数据。",
    );
  if (layers.length === 1)
    throw new GenerationError(
      provider,
      "invalid_output",
      "模型仅返回 1 张图，请确认接口支持拆图层。",
    );
  if (layers.length > MAX_LAYERS_PER_FRAME)
    throw new GenerationError(
      provider,
      "invalid_output",
      "模型返回的图层数量超过上限。",
    );
  return layers
    .map((layer, index) => {
      const parsed = layerSchema.safeParse(layer);
      if (!parsed.success || !(parsed.data.url || parsed.data.b64_json))
        throw new GenerationError(
          provider,
          "invalid_output",
          "模型返回的图层缺少有效图片。",
        );
      const {
        url,
        b64_json,
        z_index,
        zindex,
        name,
        description,
        size,
        output_format,
        outputType,
        bounding_box,
        boundingBox,
      } = parsed.data;
      const boxValue = bounding_box ?? boundingBox;
      const box = z
        .object({
          absolute: bounds.optional(),
          normalized: normalizedBounds.optional().catch(undefined),
        })
        .safeParse(boxValue);
      const tuple = bounds.safeParse(boxValue);
      return {
        url,
        b64Json: b64_json,
        zIndex: z_index ?? zindex ?? index,
        name,
        description,
        size,
        outputFormat: output_format ?? outputType,
        boundingBox: box.success
          ? box.data
          : tuple.success
            ? tuple.data.every((value) => value >= 0 && value <= 1) &&
              tuple.data[2] > tuple.data[0] &&
              tuple.data[3] > tuple.data[1]
              ? { normalized: tuple.data }
              : { absolute: tuple.data }
            : undefined,
      };
    })
    .sort((a, b) => a.zIndex - b.zIndex);
}

export type RawDecomposedLayer = ReturnType<
  typeof parseDecomposedLayersResponse
>[number];

export async function requestLayerDecomposition(
  client: OpenAI,
  provider: string,
  mode: "parameter" | "dedicated-model",
  params: LayerDecompositionProviderParams,
  formatError: (error: unknown) => string,
): Promise<RawDecomposedLayer[]> {
  const body = {
    ...params,
    prompt:
      params.prompt?.trim() ||
      "Decompose the image into separate transparent layers.",
    output_format: "png",
    ...(mode === "parameter"
      ? { layer_decomposition: true }
      : { response_format: "url", size: "2k" }),
  };
  try {
    const response = await client.post("/images/generations", {
      body,
      maxRetries: 0,
    });
    return parseDecomposedLayersResponse(response, provider);
  } catch (error) {
    if (error instanceof GenerationError) throw error;
    throw new GenerationError(provider, "api_error", formatError(error));
  }
}
