import type {
  ImageCustomSizeBounds,
  ImageModelCapabilities,
} from "../../../image-generation.js";
import type { ImageModelProfile, NormalizedModelRef } from "../types.js";

export const OPENAI_CUSTOM_SIZE_BOUNDS: ImageCustomSizeBounds = {
  maxEdge: 3840,
  minArea: 655_360,
  maxArea: 8_294_400,
  minRatio: 1 / 3,
  maxRatio: 3,
  align: 16,
};

const GPT_BASE_CAPABILITIES: ImageModelCapabilities = {
  outputFormats: ["png", "jpg", "webp"],
  qualities: ["auto", "low", "medium", "high"],
  resolutions: ["1k", "auto"],
  defaultResolution: "1k",
  inputModes: ["text-to-image", "image-to-image"],
  maxInputImages: 16,
  maxOutputs: 1,
  backgrounds: ["auto", "opaque"],
  supportsOutputCompression: true,
  moderationLevels: ["auto", "low"],
  supportsCustomSize: false,
};
const GPT_FIXED_SIZE_FRAGMENT = {
  supportsExactSize: true,
  aspectRatios: ["1:1", "3:2", "2:3"],
  exactSizes: ["1024x1024", "1536x1024", "1024x1536"],
};
const GPT_CUSTOM_SIZE_FRAGMENT = {
  supportsCustomSize: true,
  customSize: OPENAI_CUSTOM_SIZE_BOUNDS,
  resolutions: ["1k", "2k", "4k", "auto"],
  defaultResolution: "2k",
};
const GPT_EXTENDED_QUALITY_FRAGMENT = {
  qualities: [...GPT_BASE_CAPABILITIES.qualities, "xhigh", "max"],
};
const GPT_TRANSPARENT_BACKGROUND = {
  backgrounds: ["auto", "opaque", "transparent"],
  transparentBackground: true,
} as const;
const GPT_COMPLEXITY_LEVELS = ["low", "medium", "high"] as const;
const GPT_15_FIDELITIES = ["low", "high"] as const;
const GPT_MINI_FIDELITIES = ["low"] as const;
const GPT_ENHANCED_EDITS = {
  ...GPT_TRANSPARENT_BACKGROUND,
  ...GPT_EXTENDED_QUALITY_FRAGMENT,
  supportsEditMask: true,
  complexityLevels: GPT_COMPLEXITY_LEVELS,
} as const;
const GPT_GIF_SVG_FRAGMENT = {
  outputFormats: [...GPT_BASE_CAPABILITIES.outputFormats, "gif", "svg"],
  svg: {
    modes: GPT_BASE_CAPABILITIES.inputModes,
    allowCustomModel: true,
    reasoningEfforts: [
      "none",
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ],
  },
  gif: {
    modes: ["text-to-image"],
    frameCountRange: [2, 16],
    minFrameDurationMs: 20,
    defaultFrameCount: 9,
    defaultFrameDurationMs: 200,
  },
} as const;
const GPT_OPENAI_WIRE = {
  framing: "size",
  providerAspectRatio: "size-auto",
  inputTransport: "edits-multipart",
  inputImageEncoding: "multipart-raster",
  rejectSvgInput: true,
  svgMode: "output-format",
  omitAutoSize: false,
  sendPngFormatOnTransparentDefault: true,
  gifSheetBounds: { maxEdge: 3840, maxArea: 8_294_400 },
  optionsProvider: "openai",
} as const;

const GPT_FIXED = {
  family: "gpt-image",
  defaultProtocol: "openai",
  capabilities: { ...GPT_BASE_CAPABILITIES, ...GPT_FIXED_SIZE_FRAGMENT },
  sizeStrategy: {
    kind: "fixed-exact-sizes",
    exactSizes: GPT_FIXED_SIZE_FRAGMENT.exactSizes,
  },
  openaiWire: GPT_OPENAI_WIRE,
} as const;
const GPT_CUSTOM = {
  ...GPT_FIXED,
  capabilities: { ...GPT_BASE_CAPABILITIES, ...GPT_CUSTOM_SIZE_FRAGMENT },
  sizeStrategy: {
    kind: "custom-bounds",
    fitMode: "standard-grid-clamped",
    bounds: OPENAI_CUSTOM_SIZE_BOUNDS,
    explicitSizeErrorMessage: "OpenAI size 应为 auto 或 WIDTHxHEIGHT。",
    errorMessage:
      "此模型的尺寸需为 16 的倍数、比例在 1:3 至 3:1、长边不超过 3840px、总像素为 655,360–8,294,400。请说明限制后由用户选择调整。",
  },
} as const;

export const GPT_IMAGE_PROFILES: readonly ImageModelProfile[] = [
  {
    ...GPT_CUSTOM,
    id: "gpt-image-2.6-sunburst-flare",
    match: ({ leaf }) =>
      /^gpt-image-2\.6-(?:sunburst|flare)(?:-\d{4}-\d{2}-\d{2})?$/.test(leaf),
    capabilities: {
      ...GPT_CUSTOM.capabilities,
      ...GPT_ENHANCED_EDITS,
      ...GPT_GIF_SVG_FRAGMENT,
    },
  },
  {
    ...GPT_FIXED,
    id: "gpt-image-2.6-relay-alias",
    match: ({ leaf }) =>
      /^zhenzhen-image-g-v2\.6-(?:sunburst|flare|lowprice)(?:-\d{4}-\d{2}-\d{2})?$/.test(
        leaf,
      ),
    capabilities: {
      ...GPT_FIXED.capabilities,
      ...GPT_EXTENDED_QUALITY_FRAGMENT,
      ...GPT_GIF_SVG_FRAGMENT,
    },
  },
  {
    ...GPT_CUSTOM,
    id: "gpt-image-2.5-sunburst-flare",
    match: ({ leaf }) =>
      /^gpt-image-2\.5-(?:sunburst|flare)(?:-\d{4}-\d{2}-\d{2})?$/.test(leaf),
    capabilities: { ...GPT_CUSTOM.capabilities, ...GPT_ENHANCED_EDITS },
  },
  {
    ...GPT_FIXED,
    id: "gpt-image-2.5",
    match: ({ leaf }) => /^gpt-image-2\.5(?:-\d{4}-\d{2}-\d{2})?$/.test(leaf),
  },
  {
    ...GPT_CUSTOM,
    id: "gpt-image-2",
    match: ({ leaf }) => /^gpt-image-2(?:-\d{4}-\d{2}-\d{2})?$/.test(leaf),
  },
  {
    ...GPT_FIXED,
    id: "gpt-image-1.5",
    match: ({ leaf }) => /^gpt-image-1\.5(?:-\d{4}-\d{2}-\d{2})?$/.test(leaf),
    capabilities: {
      ...GPT_FIXED.capabilities,
      ...GPT_TRANSPARENT_BACKGROUND,
      inputFidelities: GPT_15_FIDELITIES,
    },
  },
  {
    ...GPT_FIXED,
    id: "gpt-image-1-mini",
    match: ({ leaf }) => /^gpt-image-1-mini(?:-\d{4}-\d{2}-\d{2})?$/.test(leaf),
    capabilities: {
      ...GPT_FIXED.capabilities,
      ...GPT_TRANSPARENT_BACKGROUND,
      inputFidelities: GPT_MINI_FIDELITIES,
    },
  },
  {
    ...GPT_FIXED,
    id: "gpt-image-1",
    match: ({ leaf }) => /^gpt-image-1(?:-\d{4}-\d{2}-\d{2})?$/.test(leaf),
    capabilities: { ...GPT_FIXED.capabilities, ...GPT_TRANSPARENT_BACKGROUND },
  },
  {
    ...GPT_FIXED,
    id: "chatgpt-image-latest",
    match: ({ leaf }) =>
      /^chatgpt-image-latest(?:-\d{4}-\d{2}-\d{2})?$/.test(leaf),
  },
];

// The old OpenAI capability helper exposed these hints for unverified suffixes.
export function legacyGptImageHints({
  leaf,
}: NormalizedModelRef): Partial<ImageModelCapabilities> {
  if (/^gpt-image-2\.[56]-(?:sunburst|flare)(?:-|$)/.test(leaf))
    return { complexityLevels: GPT_COMPLEXITY_LEVELS };
  if (/^gpt-image-1\.5(?:-|$)/.test(leaf))
    return { inputFidelities: GPT_15_FIDELITIES };
  if (/^gpt-image-1-mini(?:-|$)/.test(leaf))
    return { inputFidelities: GPT_MINI_FIDELITIES };
  return {};
}
