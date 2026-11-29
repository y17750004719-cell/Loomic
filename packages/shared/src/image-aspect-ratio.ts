import type { ImageModelCapabilities } from "./image-generation.js";
import { normalizeCanonicalAspectRatio } from "./image-request.js";

export const IMAGE_ASPECT_RATIO_AUTO = "auto";

export function imageModelSupportsAspectRatio(
  caps?: Pick<ImageModelCapabilities, "aspectRatios">,
): boolean {
  return caps?.aspectRatios?.length !== 0;
}

export const UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO =
  "当前模型接口不支持供应商自动宽高比，请选择固定宽高比。";

export function normalizeImageAspectRatioSelection(
  value: string | undefined,
  allowedRatios: readonly string[],
  { allowCustom = false } = {},
): string | undefined {
  if (!value || allowedRatios.length === 0) return undefined;
  if (value === IMAGE_ASPECT_RATIO_AUTO) return value;
  try {
    const ratio = normalizeCanonicalAspectRatio(value);
    return allowedRatios.includes(ratio) || allowCustom ? ratio : undefined;
  } catch {
    return undefined;
  }
}

export function resolveImageAspectRatioSubmission({
  selected,
  candidate,
  supportsAspectRatio,
}: {
  selected?: string | undefined;
  candidate?: string | undefined;
  supportsAspectRatio: boolean;
}): string | undefined {
  if (!supportsAspectRatio) return undefined;
  return selected === IMAGE_ASPECT_RATIO_AUTO ? candidate : selected;
}
