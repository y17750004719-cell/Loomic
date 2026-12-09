import type { ImageCustomSizeBounds } from "@loomic/addon-sdk/image-size";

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

export interface ImageModelCapabilities {
  outputFormats: readonly ImageOutputFormat[];
  qualities: readonly string[];
  resolutions: readonly string[];
  defaultResolution?: string | undefined;
  /** Native request-body fields supported by this model on its selected protocol. */
  requestFields?: readonly string[] | undefined;
  supportsEditMask?: boolean | undefined;
  layerDecomposition?: "parameter" | "dedicated-model" | undefined;
  customSize?: ImageCustomSizeBounds | undefined;
  /** Provider-native aspect ratios accepted without converting to pixels. */
  aspectRatios?: readonly string[] | undefined;
  providerAspectRatio?:
    | "size-auto"
    | "size-auto-with-resolution"
    | "aspect-ratio-auto"
    | "omit";
  inputModes: readonly ImageGenerationMode[];
  maxInputImages?: number | undefined;
  maxOutputs: number;
  thinkingLevels?: readonly ImageThinkingLevel[] | undefined;
  defaultThinkingLevel?: ImageThinkingLevel | undefined;
  supportsCustomSize?: boolean | undefined;
  supportsExactSize?: boolean | undefined;
  exactSizes?: readonly string[] | undefined;
  backgrounds?: readonly ImageBackground[] | undefined;
  supportsOutputCompression?: boolean | undefined;
  moderationLevels?: readonly ("auto" | "low")[] | undefined;
  complexityLevels?: readonly ImageComplexity[] | undefined;
  inputFidelities?: readonly ("high" | "low")[] | undefined;
  svg?: {
    modes: readonly ImageGenerationMode[];
    model?: string | undefined;
    modelRequired?: boolean | undefined;
    reasoningEfforts: readonly ImageSvgReasoningEffort[];
  };
  gif?: {
    modes: readonly ImageGenerationMode[];
    frameCountRange: readonly [number, number];
    minFrameDurationMs: number;
    frameDurationStepMs?: number | undefined;
  };
}

export type ImageOutputOptions = {
  outputFormat?: ImageOutputFormat | undefined;
  n?: number | undefined;
  background?: ImageBackground | undefined;
  outputCompression?: number | undefined;
  moderation?: "auto" | "low" | undefined;
  complexity?: ImageComplexity | undefined;
  frameCount?: number | undefined;
  frameDurationMs?: number | undefined;
  svg?: ImageSvgOptions | undefined;
};

export interface ImageGenerationOptions {
  aspectRatio?: string | undefined;
  size?: string | undefined;
  resolution?: string | undefined;
  quality?: string | undefined;
  thinkingLevel?: ImageThinkingLevel | undefined;
}

export interface ImageGenerateParams
  extends ImageGenerationOptions,
    ImageOutputOptions {
  aspectRatioMode?: "provider" | undefined;
  prompt: string;
  model: string;
  inputImages?: string[];
  metadata?: Record<string, unknown>;
  editMask?: Buffer;
}
export interface ModelInfo {
  id: string;
  model?: string;
  displayName: string;
  description: string;
  providerId?: string;
  connectionId?: string;
  protocol?: string;
  imageCapabilities?: ImageModelCapabilities;
  supportsOutputFormat?: boolean;
  supportsSvgOutput?: boolean;
  supportsGifAnimation?: boolean;
  optionsProvider?: string;
}
export interface GeneratedImage {
  url: string;
  mimeType: string;
  width: number;
  height: number;
}
export interface AsyncImagePrediction {
  id: string;
  status: "starting" | "processing" | "succeeded" | "failed" | "canceled";
  output?: string | string[] | null;
  error?: string | null;
}

export interface LayerDecompositionProviderParams {
  model: string;
  image: string;
  prompt?: string | undefined;
}

export interface RawDecomposedLayer {
  url: string | undefined;
  b64Json: string | undefined;
  zIndex: number;
  name: string | undefined;
  description: string | undefined;
  size: string | undefined;
  outputFormat: string | undefined;
  boundingBox:
    | {
        absolute?: [number, number, number, number] | undefined;
        normalized?: [number, number, number, number] | undefined;
      }
    | undefined;
}

export interface AsyncLayerDecompositionPrediction {
  id: string;
  status: AsyncImagePrediction["status"];
  layers?: RawDecomposedLayer[];
  error?: string | null;
}
