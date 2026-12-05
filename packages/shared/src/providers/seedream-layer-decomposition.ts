import type { ImageModelCapabilities } from "../image-generation.js";

const DEDICATED_MODEL =
  /^(?:[^/]+\/)?(?:(?:doubao|dola)-)?seedream-v5(?:\.5|-flash|-pro)(?:-(?:\d{6}|\d{8}|\d{4}-\d{2}-\d{2}))?\/layer-decomposition(?:-(?:\d{6}|\d{8}|\d{4}-\d{2}-\d{2}))?$/;

export function isSeedreamLayerDecompositionModel(model: string): boolean {
  return DEDICATED_MODEL.test(
    model.split(":").at(-1)?.trim().toLowerCase() ?? "",
  );
}

export function getSeedreamLayerDecompositionCapabilities(
  model: string,
): ImageModelCapabilities | undefined {
  if (!isSeedreamLayerDecompositionModel(model)) return;
  return {
    outputFormats: ["png"],
    qualities: [],
    resolutions: ["1k", "2k", "auto"],
    defaultResolution: "2k",
    requestFields: ["image", "size", "output_format", "response_format"],
    inputModes: [],
    maxInputImages: 1,
    maxOutputs: 1,
    layerDecomposition: "dedicated-model",
  };
}
