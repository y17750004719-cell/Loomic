import type { ModelInfo } from "../image-types.js";
import { ZhenzhenVideoError as GenerationError } from "./errors.js";
import {
  ZhenzhenVideoAdapter,
  ZhenzhenVideoError,
  type ZhenzhenVideoParams,
} from "./video-adapter.js";
import type {
  ZhenzhenVideoPrediction as AsyncVideoPrediction,
  ZhenzhenVideoParams as VideoGenerateParams,
} from "./video-adapter.js";
import type { ZhenzhenVideoModel } from "./video-models.js";
type GeneratedVideo = {
  url: string;
  mimeType: string;
  width: number;
  height: number;
  durationSeconds: number;
};
export class ZhenzhenVideoProvider {
  readonly name: string;
  readonly models: readonly ModelInfo[];
  private readonly adapter: ZhenzhenVideoAdapter;
  private readonly modelDetails: ReadonlyMap<string, ZhenzhenVideoModel>;

  constructor(
    apiKey: string,
    options: {
      name: string;
      models: readonly (ZhenzhenVideoModel &
        Pick<ModelInfo, "providerId" | "connectionId" | "protocol">)[];
      fetch?: typeof fetch;
    },
  ) {
    this.name = options.name;
    this.modelDetails = new Map(
      options.models.map((model) => [model.id, model]),
    );
    this.models = options.models.map(
      ({
        id,
        model,
        displayName,
        description,
        providerId,
        connectionId,
        protocol,
      }) => ({
        id,
        model,
        displayName,
        description,
        ...(providerId ? { providerId } : {}),
        ...(connectionId ? { connectionId } : {}),
        ...(protocol ? { protocol } : {}),
      }),
    );
    this.adapter = new ZhenzhenVideoAdapter(
      apiKey,
      options.name,
      options.models.map((model) => ({
        id: model.id,
        model: model.model ?? model.id,
      })),
      options.fetch,
    );
  }

  getModelDetails(modelId: string): unknown {
    return this.modelDetails.get(modelId);
  }

  validateParams(params: VideoGenerateParams): void {
    try {
      this.adapter.validateParams(toAddonParams(params));
    } catch (error) {
      throw mapProviderError(error);
    }
  }

  async createPrediction(
    params: VideoGenerateParams,
  ): Promise<AsyncVideoPrediction> {
    try {
      return await this.adapter.createPrediction(toAddonParams(params));
    } catch (error) {
      throw mapProviderError(error);
    }
  }

  async getPrediction(predictionId: string): Promise<AsyncVideoPrediction> {
    try {
      return await this.adapter.getPrediction(predictionId);
    } catch (error) {
      throw mapProviderError(error);
    }
  }

  async generate(_params: VideoGenerateParams): Promise<GeneratedVideo> {
    throw new GenerationError(
      this.name,
      "sync_not_supported",
      "ZHENZHEN requires a background video job.",
    );
  }
}

function toAddonParams(params: VideoGenerateParams): ZhenzhenVideoParams {
  return {
    model: params.model,
    prompt: params.prompt,
    ...(params.resolution ? { resolution: params.resolution } : {}),
    ...(params.duration !== undefined ? { duration: params.duration } : {}),
    ...(params.aspectRatio ? { aspectRatio: params.aspectRatio } : {}),
    ...(params.inputImages ? { inputImages: params.inputImages } : {}),
    ...(params.inputVideo ? { inputVideo: params.inputVideo } : {}),
    ...(params.providerOptions
      ? { providerOptions: params.providerOptions }
      : {}),
    ...(params.enableAudio !== undefined
      ? { enableAudio: params.enableAudio }
      : {}),
  };
}

function mapProviderError(error: unknown): unknown {
  return error instanceof ZhenzhenVideoError
    ? new GenerationError(error.provider, error.code, error.message)
    : error;
}
