import type { ImageGenerateParams as SdkImageGenerateParams } from "@loomic/addon-sdk";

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

export type {
  AsyncImagePrediction,
  AsyncLayerDecompositionPrediction,
  GeneratedImage,
  ImageGenerationOptions,
  ImageOutputOptions,
  LayerDecompositionProviderParams,
  ModelInfo,
  RawDecomposedLayer,
} from "@loomic/addon-sdk";

export type ImageGenerateParams = SdkImageGenerateParams<Buffer, AbortSignal>;
