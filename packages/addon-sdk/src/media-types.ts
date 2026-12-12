import type {
  ImageBackground,
  ImageComplexity,
  ImageModelCapabilities,
  ImageOutputFormat,
  ImageSvgOptions,
  ImageThinkingLevel,
} from "./image-capabilities.js";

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
  resolution?: string | undefined;
  quality?: string | undefined;
  thinkingLevel?: ImageThinkingLevel | undefined;
  aspectRatio?: string | undefined;
  size?: string | undefined;
  inputFidelity?: "high" | "low" | undefined;
}

/** Metadata describing a model supported by a provider. */
export interface ModelInfo {
  /** Provider-scoped model ID, e.g. "google/nano-banana-pro" */
  id: string;
  /** Human-readable name shown to users */
  displayName: string;
  /** Short description for LLM model selection */
  description: string;
  /** URL to the model owner's avatar/icon */
  iconUrl?: string;
  /** Optional routing metadata for models supplied by a configured connection. */
  providerId?: string;
  connectionId?: string;
  protocol?: string;
  /** Provider-native model ID when `id` contains a routing prefix. */
  model?: string;
  /** Official model whose parameter rules apply to this relay alias. */
  capabilityModel?: string;
  imageCapabilities?: ImageModelCapabilities;
}

export interface ImageGenerateParams<EditMask, Signal = never>
  extends ImageGenerationOptions,
    ImageOutputOptions {
  prompt: string;
  model: string;
  inputImages?: string[];
  aspectRatioMode?: "provider" | undefined;
  task?: "upscale" | undefined;
  metadata?: Record<string, unknown>;
  editMask?: EditMask;
  signal?: Signal;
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

export interface LayerDecompositionProviderParams<Signal = never> {
  model: string;
  image: string;
  prompt?: string | undefined;
  numLayers?: number | undefined;
  layers?: readonly string[] | undefined;
  resolution?: string | undefined;
  aspectRatio?: string | undefined;
  seed?: number | undefined;
  signal?: Signal | undefined;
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
