import type {
  ImageGenerationOptions,
  ImageModelCapabilities,
  ImageOutputFormat,
  ImageOutputOptions,
} from "@loomic/shared";
import type {
  LayerDecompositionProviderParams,
  RawDecomposedLayer,
} from "./providers/layer-decomposition.js";
export type {
  ImageQuality,
  ImageResolution,
  ImageRatio,
} from "@loomic/shared";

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
  /** Whether the adapter accepts an explicit output format. */
  supportsOutputFormat?: boolean;
  supportsSvgOutput?: boolean;
  imageCapabilities?: ImageModelCapabilities;
  /** Selects the provider-owned settings UI. */
  optionsProvider?: string;
  /** GIF output is enabled only for verified provider/model combinations. */
  supportsGifAnimation?: boolean;
}

export type OutputFormat = ImageOutputFormat;

export interface ImageGenerateParams
  extends ImageGenerationOptions,
    ImageOutputOptions {
  prompt: string;
  model: string;
  inputImages?: string[];
  aspectRatioMode?: "provider" | undefined;
  task?: "upscale" | undefined;
  metadata?: Record<string, unknown>;
  editMask?: Buffer;
  signal?: AbortSignal;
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

export interface AsyncLayerDecompositionPrediction {
  id: string;
  status: AsyncImagePrediction["status"];
  layers?: RawDecomposedLayer[];
  error?: string | null;
}

export interface ImageProvider {
  decomposeLayers?(
    params: LayerDecompositionProviderParams,
  ): Promise<RawDecomposedLayer[]>;
  createLayerDecompositionPrediction?(
    params: LayerDecompositionProviderParams,
  ): Promise<AsyncLayerDecompositionPrediction>;
  getLayerDecompositionPrediction?(
    predictionId: string,
    signal?: AbortSignal,
  ): Promise<AsyncLayerDecompositionPrediction>;
  readonly name: string;
  readonly models: readonly ModelInfo[];
  cancelPrediction?(
    predictionId: string,
    signal?: AbortSignal,
  ): Promise<boolean>;
  validateParams?(params: ImageGenerateParams): void;
  generate(params: ImageGenerateParams): Promise<GeneratedImage>;
  createPrediction?(params: ImageGenerateParams): Promise<AsyncImagePrediction>;
  getPrediction?(
    predictionId: string,
    signal?: AbortSignal,
  ): Promise<AsyncImagePrediction>;
  getBalance?(): Promise<number>;
}

/** Minimal contract for future non-image language model providers. */
export interface LLMProvider {
  readonly name: string;
  chat(messages: readonly unknown[]): Promise<unknown>;
  stream(messages: readonly unknown[]): AsyncIterator<unknown>;
  getBalance?(): Promise<number>;
}

export interface VideoGenerateParams {
  prompt: string;
  model: string;
  resolution?: string | undefined;
  duration?: number | undefined;
  aspectRatio?: string | undefined;
  inputImages?: string[] | undefined;
  inputVideo?: string | undefined;
  /** Enable audio generation (only supported by some providers). */
  enableAudio?: boolean | undefined;
  providerOptions?: Record<string, unknown> | undefined;
  signal?: AbortSignal;
}

export interface GeneratedVideo {
  url: string;
  mimeType: string;
  width: number;
  height: number;
  durationSeconds: number;
  providerMetadata?: Record<string, unknown>;
}

export interface VideoProvider {
  readonly name: string;
  readonly recoveryKey?: string;
  downloadPrediction?(output: string, signal: AbortSignal): Promise<Response>;
  readonly models: readonly ModelInfo[];
  cancelPrediction?(
    predictionId: string,
    signal?: AbortSignal,
  ): Promise<boolean>;
  /** Opaque provider-owned model metadata, passed through by model listing APIs. */
  getModelDetails?(modelId: string): unknown;
  generate(params: VideoGenerateParams): Promise<GeneratedVideo>;
  validateParams?(params: VideoGenerateParams): void;
  createPrediction?(params: VideoGenerateParams): Promise<AsyncVideoPrediction>;
  getPrediction?(
    predictionId: string,
    signal?: AbortSignal,
  ): Promise<AsyncVideoPrediction>;
}

export interface AsyncVideoPrediction {
  id: string;
  status: "starting" | "processing" | "succeeded" | "failed" | "canceled";
  output?: string | null;
  error?: string | null;
  mimeType?: string;
  progress?: number;
  width?: number;
  height?: number;
  durationSeconds?: number;
  providerMetadata?: Record<string, unknown>;
}

export interface VideoPriceRate {
  /** Loomic's resolution value sent through the public generation API. */
  resolution: "720p" | "1080p";
  /** Provider-native label shown to users, for example 768P or 2K. */
  displayResolution: string;
  providerPointsPerSecond: number;
  cnyPerSecond: {
    min: number;
    max: number;
  };
}

export interface VideoPricingInfo {
  currency: "CNY";
  billingUnit: "generated_second";
  providerPointsName: string;
  evidenceDate: string;
  rates: readonly VideoPriceRate[];
}

/** Extended model info with video-specific capabilities metadata. */
export interface VideoModelInfo extends ModelInfo {
  capabilities: {
    textToVideo: boolean;
    imageToVideo: boolean;
    videoToVideo: boolean;
    audio: boolean;
    audioToggle?: boolean;
  };
  limits: {
    maxDuration: number;
    allowedDurations?: number[];
    defaultDuration?: number;
    durationMode?: "auto";
    allowedResolutions?: string[];
    allowedAspectRatios?: string[];
    maxResolution: "480p" | "720p" | "1080p" | "2160p";
    maxInputImages: number;
  };
  /** Verified provider pricing, separate from Loomic's own credit balance. */
  pricing?: VideoPricingInfo;
}
