import {
  getZhenzhenImageCapabilities,
  resolveZhenzhenImageOptions,
} from "@loomic/shared";
import type {
  AsyncImagePrediction,
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ModelInfo,
} from "../../generation/types.js";
import { GenerationError } from "../../generation/utils.js";
import {
  readZhenzhenResponse,
  uploadZhenzhenReference,
} from "./zhenzhen-client.js";
import { ZHENZHEN_CONFIG } from "./zhenzhen-config.js";
import {
  getZhenzhenImageDimensions,
  validateZhenzhenGifSize,
  zhenzhenImageOptionsSchema,
  zhenzhenImageRequestSchema,
} from "./zhenzhen-image-options.js";
import type { ZhenzhenImageRequest } from "./zhenzhen-types.js";

const STATUS_MAP: Record<string, AsyncImagePrediction["status"]> = {
  NOT_START: "starting",
  SUBMITTED: "starting",
  QUEUED: "starting",
  PENDING: "starting",
  IN_PROGRESS: "processing",
  PROCESSING: "processing",
  SUCCESS: "succeeded",
  SUCCEEDED: "succeeded",
  FAILURE: "failed",
  FAILED: "failed",
  CANCELED: "canceled",
  CANCELLED: "canceled",
};

export class ZhenzhenImageProvider implements ImageProvider {
  readonly name: string;
  readonly models: readonly ModelInfo[];
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(
    private readonly apiKey: string,
    options: {
      name: string;
      models: readonly ModelInfo[];
      fetch?: typeof fetch;
    },
  ) {
    this.name = options.name;
    this.baseUrl = ZHENZHEN_CONFIG.baseUrl;
    this.fetchImpl = options.fetch ?? fetch;
    this.models = options.models.map((model) => {
      const capabilities = getZhenzhenImageCapabilities(
        model.model ?? model.id,
      );
      return {
        ...model,
        optionsProvider: "zhenzhen",
        ...(capabilities.supportsOutputFormat
          ? { supportsOutputFormat: true }
          : {}),
        ...(capabilities.supportsGifAnimation
          ? { supportsGifAnimation: true }
          : {}),
      };
    });
  }

  private nativeModel(model: string) {
    return (
      this.models.find((candidate) => candidate.id === model)?.model ?? model
    );
  }

  validateParams(initialParams: ImageGenerateParams): void {
    const params = { ...initialParams, ...this.outputOptions(initialParams) };
    const model = this.nativeModel(params.model);
    const capabilities = getZhenzhenImageCapabilities(model);
    if (
      Object.keys(params.providerOptions ?? {}).some(
        (key) => key !== "zhenzhen",
      )
    )
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "ZHENZHEN requires providerOptions.zhenzhen.",
      );
    const options = zhenzhenImageOptionsSchema.parse(
      params.providerOptions?.zhenzhen ?? {},
    );
    if (
      (params.outputFormat ||
        Object.keys(options).some((key) => key !== "size")) &&
      !capabilities.supportsOutputFormat
    ) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `Output options are not supported by ${model}.`,
      );
    }
    if (options.complexity && !capabilities.supportsComplexity) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `ZHENZHEN does not support complexity for ${model}.`,
      );
    }
    if (params.outputFormat === "gif") {
      if (!capabilities.supportsGifAnimation || params.inputImages?.length) {
        throw new GenerationError(
          this.name,
          "unsupported_format",
          "ZHENZHEN GIF generation requires a GPT Image 2.6 model and text input without reference images.",
        );
      }
      if (
        model.toLowerCase().includes("lowprice") &&
        (options.size
          ? options.size !== "auto"
          : resolveZhenzhenImageOptions(params).resolution !== "auto")
      ) {
        throw new GenerationError(
          this.name,
          "invalid_gif_size",
          "ZHENZHEN GPT Image 2.6 Lowprice GIF requires resolution=auto. Explain the size adjustment before resubmitting.",
        );
      }
      validateZhenzhenGifSize(params, this.name);
    }
  }

  private outputOptions(params: ImageGenerateParams) {
    return zhenzhenImageRequestSchema.parse({
      ...params,
      model: `ZHENZHEN/z-image:${this.nativeModel(params.model)}`,
    });
  }

  private buildRequest(params: ImageGenerateParams): ZhenzhenImageRequest {
    const model = this.nativeModel(params.model);
    const options = resolveZhenzhenImageOptions(params);
    const body: ZhenzhenImageRequest = {
      model,
      prompt: params.prompt,
      n: 1,
      ...(params.inputImages?.length ? { images: params.inputImages } : {}),
    };
    if (/^zhenzhen-image-nb-/i.test(model)) {
      body.size =
        (params.providerOptions?.zhenzhen as { size?: string } | undefined)
          ?.size ?? options.aspectRatio;
      if (options.resolution !== "auto")
        body.metadata = { resolution: options.resolution };
      return body;
    }
    const isGif = params.outputFormat === "gif";
    if (/lowprice/i.test(model) && !isGif) {
      body.size =
        (params.providerOptions?.zhenzhen as { size?: string } | undefined)
          ?.size ?? options.aspectRatio;
      if (options.resolution !== "auto") body.resolution = options.resolution;
    } else {
      const { width, height } = getZhenzhenImageDimensions(params);
      const size = (
        params.providerOptions?.zhenzhen as { size?: string } | undefined
      )?.size;
      body.size =
        size ?? (options.resolution === "auto" ? "auto" : `${width}x${height}`);
      if (
        size &&
        size !== "auto" &&
        !size.includes("x") &&
        options.resolution !== "auto"
      )
        body.resolution = options.resolution;
    }
    const zhenzhen = zhenzhenImageOptionsSchema.parse(
      params.providerOptions?.zhenzhen ?? {},
    );
    body.quality = zhenzhen.quality ?? options.quality;
    if (params.outputFormat)
      body.output_format =
        params.outputFormat === "jpg"
          ? "jpeg"
          : params.outputFormat === "gif"
            ? "gif"
            : params.outputFormat === "webp"
              ? "webp"
              : "png";
    if (zhenzhen.background) body.background = zhenzhen.background;
    if (zhenzhen.outputCompression !== undefined)
      body.output_compression = zhenzhen.outputCompression;
    if (zhenzhen.complexity) body.complexity = zhenzhen.complexity;
    if (zhenzhen.moderation) body.moderation = zhenzhen.moderation;
    if (isGif) {
      body.frame_count = zhenzhen.frameCount ?? 9;
      body.frame_duration_ms = zhenzhen.frameDurationMs ?? 200;
    }
    return body;
  }

  async createPrediction(
    initialParams: ImageGenerateParams,
  ): Promise<AsyncImagePrediction> {
    const params = { ...initialParams, ...this.outputOptions(initialParams) };
    this.validateParams(params);
    const body = this.buildRequest(params);
    if (body.images?.length) {
      body.images = await Promise.all(
        body.images.map((source) => this.uploadReference(source)),
      );
    }
    // A timed-out paid submission must never be automatically submitted again.
    const response = await this.fetchImpl(`${this.baseUrl}/image/generations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
      redirect: "error",
    });
    const data = await this.readResponse(response, "provider_submit_failed");
    const id = data.task_id ?? data.id;
    if (typeof id !== "string" || !id.trim()) {
      throw new GenerationError(
        this.name,
        "provider_submit_failed",
        "ZHENZHEN returned no task ID.",
      );
    }
    return { id, status: "starting" };
  }

  private uploadReference(source: string): Promise<string> {
    return uploadZhenzhenReference(source, {
      apiKey: this.apiKey,
      provider: this.name,
      fetchImpl: this.fetchImpl,
    });
  }

  async getPrediction(predictionId: string): Promise<AsyncImagePrediction> {
    let response: Response;
    try {
      response = await this.fetchImpl(
        `${this.baseUrl}/image/generations/${encodeURIComponent(predictionId)}`,
        {
          headers: { Authorization: `Bearer ${this.apiKey}` },
          signal: AbortSignal.timeout(10_000),
          redirect: "error",
        },
      );
    } catch (error) {
      throw new GenerationError(
        this.name,
        "provider_query_network_error",
        `ZHENZHEN task query failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const body = await this.readResponse(
      response,
      response.status === 429 || response.status >= 500
        ? "provider_query_unavailable"
        : "provider_query_failed",
    );
    const data = body.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new GenerationError(
        this.name,
        "provider_query_failed",
        "ZHENZHEN returned an invalid task record.",
      );
    }
    const task = data as Record<string, unknown>;
    const status =
      typeof task.status === "string"
        ? STATUS_MAP[task.status.toUpperCase()]
        : undefined;
    if (!status)
      throw new GenerationError(
        this.name,
        "provider_query_failed",
        `ZHENZHEN returned an unknown task status: ${String(task.status)}`,
      );
    return {
      id: predictionId,
      status,
      ...(typeof task.result_url === "string"
        ? { output: task.result_url }
        : {}),
      ...(typeof (task.fail_reason ?? task.error) === "string"
        ? { error: (task.fail_reason ?? task.error) as string }
        : {}),
    };
  }

  private async readResponse(
    response: Response,
    code: string,
  ): Promise<Record<string, unknown>> {
    return readZhenzhenResponse(response, this.apiKey, this.name, code);
  }

  async generate(_params: ImageGenerateParams): Promise<GeneratedImage> {
    throw new GenerationError(
      this.name,
      "sync_not_supported",
      "ZHENZHEN requires a background image job. Use createPrediction() and getPrediction().",
    );
  }
}
