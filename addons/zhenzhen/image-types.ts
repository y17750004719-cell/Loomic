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
  regionEdit?: "mask" | "reference-images" | undefined;
  /** Provider-native aspect ratios accepted without converting to pixels. */
  aspectRatios?: readonly string[] | undefined;
  inputModes: readonly ImageGenerationMode[];
  maxInputImages?: number | undefined;
  maxOutputs: number;
  thinkingLevels?: readonly ImageThinkingLevel[] | undefined;
  defaultThinkingLevel?: ImageThinkingLevel | undefined;
  supportsCustomSize?: boolean | undefined;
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
  providerOptions?: Record<string, unknown> | undefined;
};

export interface ImageGenerationOptions {
  apiVersion?: "v2" | undefined;
  ratio?: string | undefined;
  resolution?: string | undefined;
  quality?: string | undefined;
  thinkingLevel?: ImageThinkingLevel | undefined;
  customRatio?: string | undefined;
}

export interface ImageGenerateParams
  extends ImageGenerationOptions,
    ImageOutputOptions {
  prompt: string;
  model: string;
  inputImages?: string[];
  metadata?: Record<string, unknown>;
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
