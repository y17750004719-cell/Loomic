import type { ImageRegion } from "@loomic/addon-sdk";
import sharp from "sharp";
import { ZHENZHEN_CONFIG } from "../config.js";
import {
  getZhenzhenImageCapabilities,
  resolveZhenzhenImageOptions,
} from "../image-options.js";
import type {
  AsyncImagePrediction,
  GeneratedImage,
  ImageGenerateParams,
  ModelInfo,
} from "../image-types.js";
import { normalizeLegacyImageOutputOptions } from "../legacy-image-options.js";
import { readZhenzhenResponse, uploadZhenzhenReference } from "./client.js";
import { ZhenzhenVideoError as GenerationError } from "./errors.js";
import type { ZhenzhenImageRequest } from "./image-request-types.js";
import {
  getZhenzhenImageDimensions,
  validateZhenzhenGifSize,
  zhenzhenImageOptionsSchema,
  zhenzhenImageRequestSchema,
} from "./image-schema.js";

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

export class ZhenzhenImageProvider {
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
        ...(capabilities.supportsSvgOutput ? { supportsSvgOutput: true } : {}),
        imageCapabilities: capabilities.imageCapabilities,
      };
    });
  }

  private nativeModel(model: string) {
    return (
      this.models.find((candidate) => candidate.id === model)?.model ?? model
    );
  }

  validateParams(initialParams: ImageGenerateParams): void {
    const normalized = normalizeLegacyImageOutputOptions(
      initialParams,
    ) as ImageGenerateParams;
    const model = this.nativeModel(normalized.model);
    const capabilities = getZhenzhenImageCapabilities(model);
    if (
      normalized.outputFormat &&
      !capabilities.imageCapabilities.outputFormats.includes(
        normalized.outputFormat,
      )
    )
      throw new GenerationError(
        this.name,
        "unsupported_format",
        `${normalized.outputFormat} output is not supported for ${model}.`,
      );
    const params = { ...normalized, ...this.outputOptions(normalized) };
    const outputCount = params.n ?? 1;
    if (
      !Number.isInteger(outputCount) ||
      outputCount < 1 ||
      outputCount > capabilities.imageCapabilities.maxOutputs
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        `This model supports 1-${capabilities.imageCapabilities.maxOutputs} output image(s).`,
      );
    if (
      (params.outputFormat === "svg" || params.outputFormat === "gif") &&
      outputCount !== 1
    )
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "SVG and GIF output require n=1.",
      );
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
    const hasOutputOptions = Boolean(
      params.outputFormat ||
        params.background ||
        params.outputCompression !== undefined ||
        params.complexity ||
        params.moderation ||
        params.frameCount !== undefined ||
        params.frameDurationMs !== undefined ||
        params.svg,
    );
    if (hasOutputOptions && !capabilities.supportsOutputFormat) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `Output options are not supported by ${model}.`,
      );
    }
    if (params.complexity && !capabilities.supportsComplexity) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `ZHENZHEN does not support complexity for ${model}.`,
      );
    }
    if (
      params.frameDurationMs !== undefined &&
      params.frameDurationMs % 10 !== 0
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        "ZHENZHEN GIF frame duration must use 10ms increments.",
      );
    if (params.outputFormat === "gif" && params.complexity !== undefined)
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "ZHENZHEN complexity is available for static images only.",
      );
    if (params.outputFormat === "svg") {
      if (!capabilities.supportsSvgOutput || params.inputImages?.length)
        throw new GenerationError(
          this.name,
          "unsupported_format",
          "ZHENZHEN SVG output requires a GPT Image 2.6 model and text input.",
        );
      if (params.svg?.model !== "gpt-5.4-mini")
        throw new GenerationError(
          this.name,
          "unsupported_option",
          'ZHENZHEN SVG output requires svg.model="gpt-5.4-mini".',
        );
      const efforts =
        capabilities.imageCapabilities.svg?.reasoningEfforts ?? [];
      if (
        params.svg.reasoning?.effort &&
        !efforts.includes(params.svg.reasoning.effort)
      )
        throw new GenerationError(
          this.name,
          "unsupported_option",
          "ZHENZHEN SVG reasoning effort is not supported.",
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
    const normalized = normalizeLegacyImageOutputOptions({
      ...params,
      model: `ZHENZHEN/z-image:${this.nativeModel(params.model)}`,
    }) as ImageGenerateParams;
    return zhenzhenImageRequestSchema.parse(normalized);
  }

  private buildRequest(params: ImageGenerateParams): ZhenzhenImageRequest {
    const model = this.nativeModel(params.model);
    const options = resolveZhenzhenImageOptions(params);
    const body: ZhenzhenImageRequest = {
      model,
      prompt: params.prompt,
      n: params.n ?? 1,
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
    body.quality = options.quality;
    if (params.n !== undefined) body.n = params.n;
    if (params.outputFormat)
      body.output_format =
        params.outputFormat === "jpg"
          ? "jpeg"
          : params.outputFormat === "gif"
            ? "gif"
            : params.outputFormat === "webp"
              ? "webp"
              : params.outputFormat === "svg"
                ? "svg"
                : "png";
    if (params.background) body.background = params.background;
    if (params.outputCompression !== undefined)
      body.output_compression = params.outputCompression;
    if (params.complexity) body.complexity = params.complexity;
    if (params.moderation) body.moderation = params.moderation;
    if (params.outputFormat === "svg" && params.svg)
      body.svg = {
        ...(params.svg.model ? { model: params.svg.model } : {}),
        ...(params.svg.reasoning?.effort
          ? { reasoning: { effort: params.svg.reasoning.effort } }
          : {}),
      };
    if (isGif) {
      body.frame_count = params.frameCount ?? 9;
      body.frame_duration_ms = params.frameDurationMs ?? 200;
    }
    return body;
  }

  async createRegionPrediction(
    params: ImageGenerateParams,
    region: ImageRegion,
  ) {
    if (
      getZhenzhenImageCapabilities(this.nativeModel(params.model))
        .imageCapabilities.regionEdit !== "mask"
    ) {
      throw new GenerationError(
        this.name,
        "invalid_input",
        "This ZHENZHEN model does not support mask editing.",
      );
    }
    if (params.outputFormat === "gif" || params.outputFormat === "svg") {
      throw new GenerationError(
        this.name,
        "unsupported_format",
        "ZHENZHEN mask editing requires static images.",
      );
    }
    // Transparent pixels mark the edit, opaque white preserves the source.
    const rgba = Buffer.alloc(region.selection.length * 4, 255);
    for (let index = 0; index < region.selection.length; index++) {
      if (region.selection[index]! > 0) rgba[index * 4 + 3] = 0;
    }
    const mask = await sharp(rgba, {
      raw: { width: region.width, height: region.height, channels: 4 },
    })
      .png()
      .toBuffer();
    return this.submitPrediction(
      {
        ...params,
        outputFormat: params.outputFormat ?? "png",
        inputImages: [region.original],
      },
      `data:image/png;base64,${mask.toString("base64")}`,
    );
  }

  createPrediction(params: ImageGenerateParams) {
    return this.submitPrediction(params);
  }

  private async submitPrediction(
    initialParams: ImageGenerateParams,
    mask?: string,
  ): Promise<AsyncImagePrediction> {
    this.validateParams(initialParams);
    const normalized = normalizeLegacyImageOutputOptions(
      initialParams,
    ) as ImageGenerateParams;
    const params = { ...normalized, ...this.outputOptions(normalized) };
    const body = this.buildRequest(params);
    if (body.images?.length) {
      body.images = await Promise.all(
        body.images.map((source) => this.uploadReference(source)),
      );
    }
    if (mask) body.mask_url = await this.uploadReference(mask);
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
