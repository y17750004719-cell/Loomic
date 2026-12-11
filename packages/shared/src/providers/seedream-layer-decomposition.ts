import { isSeedreamLayerDecomposition } from "../models/image-catalog/families/seedream.js";
import {
  normalizeCatalogModelName,
  resolveImageModelView,
} from "../models/image-catalog/registry.js";

export function isSeedreamLayerDecompositionModel(model: string): boolean {
  return isSeedreamLayerDecomposition(normalizeCatalogModelName(model));
}

export function getSeedreamLayerDecompositionCapabilities(model: string) {
  if (isSeedreamLayerDecompositionModel(model))
    return resolveImageModelView(model, "openai").capabilities;
}
