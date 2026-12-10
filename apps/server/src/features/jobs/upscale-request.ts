import {
  fitRegionSizeToBounds,
  pickNearestAspectRatio,
} from "@loomic/addon-sdk/image-size";
import {
  IMAGE_RATIOS,
  type ImageModelCapabilities,
  supportsImageUpscale,
} from "@loomic/shared";
import type { ImageGenerateParams } from "../../generation/types.js";
import { GenerationError } from "../../generation/utils.js";

const DEFAULT_UPSCALE_PROMPT =
  "Upscale and restore only the reference image. Preserve its exact composition, subjects, fine details, lighting, colors, style, and every word and logo. Improve resolution, edge sharpness, and faithful textures while removing blur, noise, and compression artifacts. Do not add, remove, or replace any elements.";

function pickHighestUpscaleResolution(supported: readonly string[]) {
  for (const tier of ["4k", "2k", "1.5k", "1k", "0.5k", "auto"]) {
    const value = supported.find((size) => size.toLowerCase() === tier);
    if (value !== undefined) return value;
  }
  return supported[0];
}

function pickHighestExactSize(
  width: number,
  height: number,
  exactSizes: readonly string[],
) {
  const candidates = exactSizes.flatMap((size) => {
    const match = /^([1-9]\d*)x([1-9]\d*)$/i.exec(size);
    if (!match) return [];
    const w = Number(match[1]);
    const h = Number(match[2]);
    return [
      {
        size,
        distance: Math.abs(Math.log(w / h / (width / height))),
        area: w * h,
        edge: Math.max(w, h),
      },
    ];
  });
  const minDistance = Math.min(...candidates.map(({ distance }) => distance));
  return candidates
    .filter(({ distance }) => distance - minDistance <= 1e-6)
    .sort((a, b) => b.area - a.area || b.edge - a.edge)[0]?.size;
}

export function buildUpscaleGenerateParams(
  params: ImageGenerateParams,
  image: { dataUrl: string; width: number; height: number },
  capabilities: ImageModelCapabilities | undefined,
): ImageGenerateParams {
  if (!supportsImageUpscale(capabilities))
    throw new GenerationError(
      "image",
      "invalid_input",
      "该模型不支持高清处理。",
    );
  const {
    editMask,
    size,
    aspectRatio,
    aspectRatioMode,
    resolution,
    outputFormat,
    background,
    inputFidelity,
    task,
    ...rest
  } = params;
  const result: ImageGenerateParams = {
    ...rest,
    inputImages: [image.dataUrl],
    prompt: DEFAULT_UPSCALE_PROMPT,
    ...(capabilities.nativeUpscale === true ? { task: "upscale" } : {}),
    ...(capabilities.inputFidelities?.includes("high")
      ? { inputFidelity: "high" }
      : {}),
  };
  const { width, height } = image;
  if (capabilities.customSize) {
    const scale = 4096 / Math.max(width, height);
    const fitted = fitRegionSizeToBounds(
      width * scale,
      height * scale,
      capabilities.customSize,
    );
    if (fitted) return { ...result, size: `${fitted.width}x${fitted.height}` };
    if (capabilities.resolutions.includes("auto"))
      return { ...result, resolution: "auto" };
  } else if (capabilities.exactSizes?.length) {
    const size = pickHighestExactSize(width, height, capabilities.exactSizes);
    if (size) return { ...result, size };
  }
  result.aspectRatio = pickNearestAspectRatio(
    width,
    height,
    capabilities.aspectRatios?.length
      ? capabilities.aspectRatios
      : Object.values(IMAGE_RATIOS),
  );
  const tier = pickHighestUpscaleResolution(capabilities.resolutions);
  if (tier !== undefined) result.resolution = tier;
  return result;
}
