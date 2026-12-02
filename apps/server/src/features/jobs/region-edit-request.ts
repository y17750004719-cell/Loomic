import type { ImageRegion } from "@loomic/addon-sdk";
import { createTransparentEditMask } from "@loomic/addon-sdk/image-expand";
import {
  fitRegionSizeToBounds,
  pickNearestAspectRatio,
  pickRegionResolution,
} from "@loomic/addon-sdk/image-size";
import {
  IMAGE_RATIOS,
  type ImageModelCapabilities,
  resolveRegionEditStrategy,
} from "@loomic/shared";
import type { ImageGenerateParams } from "../../generation/types.js";
import { GenerationError } from "../../generation/utils.js";

export async function buildRegionEditGenerateParams(
  params: ImageGenerateParams,
  region: ImageRegion,
  capabilities: ImageModelCapabilities | undefined,
): Promise<ImageGenerateParams> {
  const strategy = resolveRegionEditStrategy(capabilities);
  if (!strategy)
    throw new GenerationError(
      "image",
      "invalid_input",
      "该模型不支持区域编辑。",
    );

  const {
    editMask: _editMask,
    size,
    aspectRatioMode,
    outputFormat,
    resolution,
    ...cleanParams
  } = params;
  const preservedOptions =
    strategy === "mask"
      ? {
          ...(size !== undefined ? { size } : {}),
          ...(aspectRatioMode !== undefined ? { aspectRatioMode } : {}),
          ...(outputFormat !== undefined ? { outputFormat } : {}),
        }
      : {};
  const result: ImageGenerateParams = {
    ...cleanParams,
    ...preservedOptions,
    inputImages:
      strategy === "mask"
        ? [region.original]
        : [region.original, region.marked],
    ...(strategy === "mask"
      ? { editMask: await createTransparentEditMask(region) }
      : {}),
  };

  if (
    params.aspectRatio !== undefined ||
    (strategy === "mask" &&
      (size !== undefined || aspectRatioMode !== undefined))
  )
    return resolution === undefined ? result : { ...result, resolution };

  if (capabilities?.customSize) {
    const fitted = fitRegionSizeToBounds(
      region.width,
      region.height,
      capabilities.customSize,
    );
    if (fitted) result.size = `${fitted.width}x${fitted.height}`;
    else if (capabilities.resolutions.includes("auto"))
      result.resolution = "auto";
  } else if (capabilities?.exactSizes?.length) {
    result.size = pickNearestAspectRatio(
      region.width,
      region.height,
      capabilities.exactSizes.map((size) => size.replace("x", ":")),
    ).replace(":", "x");
  } else {
    result.aspectRatio = pickNearestAspectRatio(
      region.width,
      region.height,
      capabilities?.aspectRatios?.length
        ? capabilities.aspectRatios
        : Object.values(IMAGE_RATIOS),
    );
    const resolution = pickRegionResolution(
      region.width,
      region.height,
      capabilities?.resolutions ?? [],
    );
    if (resolution !== undefined) result.resolution = resolution;
  }
  return result;
}
