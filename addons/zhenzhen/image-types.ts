import type {
  ImageGenerateParams as SdkImageGenerateParams,
  LayerDecompositionProviderParams as SdkLayerDecompositionProviderParams,
} from "@loomic/addon-sdk";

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
  ModelInfo,
  RawDecomposedLayer,
} from "@loomic/addon-sdk";

export type LayerDecompositionProviderParams =
  SdkLayerDecompositionProviderParams<AbortSignal>;

export type ImageGenerateParams = SdkImageGenerateParams<Buffer, AbortSignal>;
