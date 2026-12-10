import type {
  ImageBackground,
  ImageComplexity,
  ImageModelCapabilities,
  ImageOutputFormat,
  ImageSvgOptions,
  ImageThinkingLevel,
} from "@loomic/addon-sdk/image-capabilities";

export type {
  ImageOutputFormat,
  ImageBackground,
  ImageComplexity,
  ImageGenerationMode,
  ImageThinkingLevel,
  ImageSvgReasoningEffort,
  ImageSvgOptions,
  LayerDecompositionCapabilities,
  ImageModelCapabilities,
} from "@loomic/addon-sdk/image-capabilities";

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
  numLayers?: number | undefined;
  layers?: readonly string[] | undefined;
  resolution?: string | undefined;
  aspectRatio?: string | undefined;
  seed?: number | undefined;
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
