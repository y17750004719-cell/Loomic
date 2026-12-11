import {
  SEEDREAM_5_5_PROFILE,
  isOfficialSeedream55,
  isSeedream55,
} from "../models/image-catalog/families/seedream.js";
import {
  normalizeCatalogModelName,
  resolveImageModelView,
} from "../models/image-catalog/registry.js";
import {
  calculateImageModelSize,
  resolveImageModelOptions,
} from "../models/image-catalog/resolver.js";
import type { ImageCatalogInput } from "../models/image-catalog/types.js";

export { SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS } from "../models/image-catalog/families/seedream.js";

type SeedreamImageInput = Omit<ImageCatalogInput, "task">;

export function isSeedream55Model(model: string): boolean {
  return isSeedream55(normalizeCatalogModelName(model));
}

export function isOfficialSeedream55Model(model: string): boolean {
  return isOfficialSeedream55(normalizeCatalogModelName(model));
}

export function getSeedreamImageCapabilities(model: string) {
  if (isSeedream55Model(model))
    return resolveImageModelView(model, "openai").capabilities;
}

export function resolveSeedreamImageOptions({
  model,
  size,
  aspectRatio,
  resolution,
}: SeedreamImageInput) {
  const options = resolveImageModelOptions(
    { model, size, aspectRatio, resolution },
    "openai",
    { profile: SEEDREAM_5_5_PROFILE },
  );
  return { ...options, quality: undefined };
}

export function calculateSeedreamImageSize({
  model,
  size,
  aspectRatio,
  resolution,
  aspectRatioMode,
}: SeedreamImageInput) {
  return calculateImageModelSize(
    { model, size, aspectRatio, resolution, aspectRatioMode },
    "openai",
    { profile: SEEDREAM_5_5_PROFILE },
  );
}
