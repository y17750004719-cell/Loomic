import type { ImageCustomSizeBounds } from "../../../image-generation.js";
import type {
  ImageModelProfile,
  NormalizedModelRef,
  OpenAIImageWireSpec,
} from "../types.js";

const SEEDREAM_5_5_MODEL_RE =
  /^(?:(?:doubao|dola)-)?seedream-(?:v5(?:\.5|-pro)|5[.-]5)(?:-(?:\d{6}|\d{8}|\d{4}-\d{2}-\d{2}))?$/;
const OFFICIAL_SEEDREAM_5_5_MODEL_RE =
  /^(?:doubao|dola)-seedream-5[.-]5(?:-(?:\d{6}|\d{8}|\d{4}-\d{2}-\d{2}))?$/;
const DEDICATED_MODEL =
  /^(?:[^/]+\/)?(?:(?:doubao|dola)-)?seedream-v5(?:\.5|-flash|-pro)(?:-(?:\d{6}|\d{8}|\d{4}-\d{2}-\d{2}))?\/layer-decomposition(?:-(?:\d{6}|\d{8}|\d{4}-\d{2}-\d{2}))?$/;

export function isSeedream55({ leaf }: NormalizedModelRef): boolean {
  return SEEDREAM_5_5_MODEL_RE.test(leaf);
}

export function isOfficialSeedream55({ leaf }: NormalizedModelRef): boolean {
  return OFFICIAL_SEEDREAM_5_5_MODEL_RE.test(leaf);
}

export function isSeedreamLayerDecomposition({
  afterColon,
}: NormalizedModelRef): boolean {
  return DEDICATED_MODEL.test(afterColon);
}

export const SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS: ImageCustomSizeBounds = {
  maxEdge: 4096,
  minEdge: 240,
  minArea: 921_600,
  maxArea: 4_624_220,
  minRatio: 1 / 16,
  maxRatio: 16,
  align: 16,
};
const SEEDREAM_WIRE: OpenAIImageWireSpec = {
  framing: "size",
  providerAspectRatio: "size-auto-with-resolution",
  inputTransport: "generations-json",
  inputImageEncoding: "data-uri-array",
  omitAutoSize: true,
  optionsProvider: "openai",
};

export const SEEDREAM_LAYER_DECOMPOSITION_PROFILE: ImageModelProfile = {
  id: "seedream-layer-decomposition",
  family: "seedream",
  defaultProtocol: "openai",
  match: isSeedreamLayerDecomposition,
  capabilities: {
    outputFormats: ["png"],
    qualities: [],
    resolutions: ["1k", "2k", "auto"],
    defaultResolution: "2k",
    requestFields: ["image", "size", "output_format", "response_format"],
    inputModes: [],
    maxInputImages: 1,
    maxOutputs: 1,
    layerDecomposition: "dedicated-model",
  },
  // Generic image sizing previously used these exact sizes. Decomposition
  // requests bypass generic sizing and use their own wire resolution.
  sizeStrategy: {
    kind: "fixed-exact-sizes",
    exactSizes: ["1024x1024", "1536x1024", "1024x1536"],
  },
  openaiWire: SEEDREAM_WIRE,
};

// Seedream 5.0 requires its own verified contract before it can be registered.
export const SEEDREAM_5_5_PROFILE: ImageModelProfile = {
  id: "seedream-5.5",
  family: "seedream",
  defaultProtocol: "openai",
  match: isSeedream55,
  capabilities: {
    outputFormats: ["png", "jpg"],
    qualities: [],
    resolutions: ["1k", "1.5k", "2k", "auto"],
    defaultResolution: "2k",
    requestFields: ["size", "output_format", "background"],
    inputModes: ["text-to-image", "image-to-image"],
    maxInputImages: 10,
    maxOutputs: 1,
    transparentBackground: true,
    backgrounds: ["auto", "opaque", "transparent"],
    supportsCustomSize: true,
    customSize: SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS,
  },
  dynamicCapabilities: (ref) =>
    isOfficialSeedream55(ref) ? { layerDecomposition: "parameter" } : undefined,
  sizeStrategy: {
    kind: "custom-bounds",
    fitMode: "target-area",
    bounds: SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS,
    targetAreas: { "1k": 1_048_576, "1.5k": 2_359_296, "2k": 4_194_304 },
    providerModeEdges: { "1k": 1024, "1.5k": 1536, "2k": 2048 },
    resolutionErrorMessage: "Seedream 5.5 仅支持 1K、1.5K、2K 或自动清晰度。",
    explicitSizeErrorMessage: "Seedream size 应为 auto 或 WIDTHxHEIGHT。",
    errorMessage:
      "Seedream 5.5 的尺寸需为 16 的倍数、比例在 1:16 至 16:1、边长为 240–4096px、总像素为 921,600–4,624,220。",
    fitErrorMessage: "Seedream 5.5 无法为当前宽高比计算合法尺寸。",
  },
  openaiWire: { ...SEEDREAM_WIRE, sendPngFormatOnTransparentDefault: true },
};

export const SEEDREAM_IMAGE_PROFILES = [
  SEEDREAM_LAYER_DECOMPOSITION_PROFILE,
  SEEDREAM_5_5_PROFILE,
];
