import type { ImageCustomSizeBounds } from "./image-size.js";

export type ImageOutputFormat = "png" | "jpg" | "webp" | "gif" | "svg";
export type ImageBackground = "auto" | "opaque" | "transparent";
export type ImageComplexity = "low" | "medium" | "high";
export type ImageGenerationMode = "text-to-image" | "image-to-image";
export type ImageThinkingLevel = "minimal" | "medium" | "high";
export type ImageSvgReasoningEffort =
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export interface ImageSvgOptions {
  model?: string | undefined;
  reasoning?: { effort?: ImageSvgReasoningEffort | undefined } | undefined;
}

export interface LayerDecompositionCapabilities {
  maxPromptLength?: number | undefined;
  numLayersRange?: readonly [number, number] | undefined;
  defaultNumLayers?: number | undefined;
  supportsNamedLayers?: boolean | undefined;
  maxLayerDescriptionLength?: number | undefined;
  resolutions?: readonly string[] | undefined;
  defaultResolution?: string | undefined;
  aspectRatios?: readonly string[] | undefined;
  defaultAspectRatio?: string | undefined;
  supportsSeed?: boolean | undefined;
}

export interface ImageModelCapabilities {
  outputFormats: readonly ImageOutputFormat[];
  qualities: readonly string[];
  defaultQuality?: string | undefined;
  resolutions: readonly string[];
  defaultResolution?: string | undefined;
  /** Native request-body fields supported by this model on its selected protocol. */
  requestFields?: readonly string[] | undefined;
  /** Whether the model's wire protocol accepts an alpha edit mask. */
  supportsEditMask?: boolean | undefined;
  transparentBackground?: boolean | undefined;
  /** Provider-native aspect ratios accepted without converting to pixels. */
  aspectRatios?: readonly string[] | undefined;
  /** How this model requests provider-selected framing on its wire protocol. */
  providerAspectRatio?:
    | "size-auto"
    | "size-auto-with-resolution"
    | "aspect-ratio-auto"
    | "omit";
  layerDecomposition?: "parameter" | "dedicated-model" | undefined;
  inputModes: readonly ImageGenerationMode[];
  maxInputImages?: number | undefined;
  maxOutputs: number;
  thinkingLevels?: readonly ImageThinkingLevel[] | undefined;
  defaultThinkingLevel?: ImageThinkingLevel | undefined;
  supportsCustomSize?: boolean | undefined;
  customSize?: ImageCustomSizeBounds | undefined;
  supportsExactSize?: boolean | undefined;
  /** Explicit WxH values accepted by a fixed-size model. */
  exactSizes?: readonly string[] | undefined;
  backgrounds?: readonly ImageBackground[] | undefined;
  supportsOutputCompression?: boolean | undefined;
  moderationLevels?: readonly ("auto" | "low")[] | undefined;
  defaultModeration?: "auto" | "low" | undefined;
  complexityLevels?: readonly ImageComplexity[] | undefined;
  inputFidelities?: readonly ("high" | "low")[] | undefined;
  svg?: {
    modes: readonly ImageGenerationMode[];
    model?: string | undefined;
    allowCustomModel?: boolean | undefined;
    modelRequired?: boolean | undefined;
    reasoningEfforts: readonly ImageSvgReasoningEffort[];
  };
  gif?: {
    modes: readonly ImageGenerationMode[];
    frameCountRange: readonly [number, number];
    minFrameDurationMs: number;
    frameDurationStepMs?: number | undefined;
    defaultFrameCount?: number | undefined;
    defaultFrameDurationMs?: number | undefined;
    excludeComplexity?: boolean | undefined;
    requiresAutoSize?: boolean | undefined;
  };
  nativeUpscale?: boolean | undefined;
  layerDecompositionOptions?: LayerDecompositionCapabilities | undefined;
}
