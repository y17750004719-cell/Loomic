import { ZHENZHEN_CONFIG } from "../config.js";
import {
  ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL,
  ZHENZHEN_NB3_LAYER_MODEL,
  getZhenzhenImageCapabilities,
  getZhenzhenNb3Variant,
  resolveZhenzhenImageOptions,
} from "../image-options.js";
import type {
  AsyncImagePrediction,
  AsyncLayerDecompositionPrediction,
  GeneratedImage,
  ImageGenerateParams,
  LayerDecompositionProviderParams,
  ModelInfo,
  RawDecomposedLayer,
} from "../image-types.js";
import { readZhenzhenResponse, uploadZhenzhenReference } from "./client.js";
import { ZhenzhenVideoError as GenerationError } from "./errors.js";
import type { ZhenzhenImageRequest } from "./image-request-types.js";
import {
  getZhenzhenImageDimensions,
  validateZhenzhenGifSize,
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

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value))
    return value as Record<string, unknown>;
}

function imageUrl(value: unknown, httpsOnly = false) {
  if (typeof value !== "string" || !value.trim()) return;
  try {
    const url = new URL(value);
    if (
      (url.protocol === "https:" || (!httpsOnly && url.protocol === "http:")) &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    return;
  }
}

function readDecomposedLayers(
  task: Record<string, unknown>,
): RawDecomposedLayer[] {
  const content = asRecord(asRecord(task.data)?.content ?? task.content);
  const structured = content?.layers;
  const candidates = Array.isArray(structured)
    ? structured
    : (structured === null || structured === undefined) &&
        Array.isArray(content?.image_urls)
      ? content.image_urls.map((url: unknown, zindex: number) => ({
          url,
          zindex,
        }))
      : [];
  const sorted = candidates
    .flatMap((candidate: unknown) => {
      const layer = asRecord(candidate);
      const url = imageUrl(layer?.url);
      const zIndex = layer?.zindex;
      return url &&
        typeof zIndex === "number" &&
        Number.isInteger(zIndex) &&
        zIndex >= 0
        ? [{ url, zIndex }]
        : [];
    })
    .sort((a, b) => a.zIndex - b.zIndex);
  const layers = new Map<string, RawDecomposedLayer>();
  for (const { url, zIndex } of sorted) {
    if (layers.has(url)) continue;
    layers.set(url, {
      url,
      zIndex,
      name: layers.size === 0 ? "背景层" : undefined,
      b64Json: undefined,
      description: undefined,
      size: undefined,
      outputFormat: undefined,
      boundingBox: undefined,
    });
  }
  return [...layers.values()];
}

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
    const model = this.nativeModel(initialParams.model);
    const capabilities = getZhenzhenImageCapabilities(model);
    if (
      capabilities.imageCapabilities.layerDecomposition === "dedicated-model" &&
      capabilities.imageCapabilities.inputModes.length === 0
    )
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `${model} is only available for layer decomposition.`,
      );
    const nb3Variant = getZhenzhenNb3Variant(model);
    if (nb3Variant) {
      const maxPromptLength = nb3Variant === "lowprice" ? 5000 : 10000;
      if (
        !initialParams.prompt.trim() ||
        [...initialParams.prompt].length > maxPromptLength
      )
        throw new GenerationError(
          this.name,
          "invalid_input",
          `ZHENZHEN prompt must contain 1–${maxPromptLength} characters.`,
        );
      if (
        initialParams.metadata?.seed !== undefined ||
        initialParams.metadata?.negative_prompt !== undefined
      )
        throw new GenerationError(
          this.name,
          "unsupported_option",
          `seed and negative_prompt are not supported for ${model}.`,
        );
    }
    if (initialParams.editMask) {
      if (capabilities.imageCapabilities.supportsEditMask !== true)
        throw new GenerationError(
          this.name,
          "unsupported_option",
          "This ZHENZHEN model does not support edit masks.",
        );
      if (
        initialParams.outputFormat === "gif" ||
        initialParams.outputFormat === "svg"
      )
        throw new GenerationError(
          this.name,
          "unsupported_format",
          "ZHENZHEN mask editing requires static images.",
        );
      if (!initialParams.inputImages?.length)
        throw new GenerationError(
          this.name,
          "invalid_input",
          "ZHENZHEN mask editing requires at least one input image.",
        );
    }
    if (
      initialParams.aspectRatioMode &&
      !capabilities.imageCapabilities.providerAspectRatio
    )
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `Provider-selected aspect ratio is not supported for ${model}.`,
      );
    if (
      initialParams.aspectRatioMode &&
      (initialParams.aspectRatio !== undefined ||
        initialParams.size !== undefined)
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        "Provider-selected aspect ratio cannot be combined with a fixed aspect ratio or size.",
      );
    if (
      initialParams.outputFormat &&
      !capabilities.imageCapabilities.outputFormats.includes(
        initialParams.outputFormat,
      )
    )
      throw new GenerationError(
        this.name,
        "unsupported_format",
        `${initialParams.outputFormat} output is not supported for ${model}.`,
      );
    const params = { ...initialParams, ...this.outputOptions(initialParams) };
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
    const caps = capabilities.imageCapabilities;
    if (hasOutputOptions && !caps.outputFormats.length) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `Output options are not supported by ${model}.`,
      );
    }
    if (
      params.complexity &&
      !caps.complexityLevels?.includes(params.complexity)
    ) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `ZHENZHEN does not support complexity for ${model}.`,
      );
    }
    const gif = caps.gif;
    const mode = params.inputImages?.length
      ? "image-to-image"
      : "text-to-image";
    if (
      params.frameDurationMs !== undefined &&
      gif?.frameDurationStepMs &&
      params.frameDurationMs % gif.frameDurationStepMs !== 0
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        `ZHENZHEN GIF frame duration must use ${gif.frameDurationStepMs}ms increments.`,
      );
    if (
      params.outputFormat === "gif" &&
      gif?.excludeComplexity &&
      params.complexity !== undefined
    )
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "ZHENZHEN complexity is available for static images only.",
      );
    if (params.outputFormat === "svg") {
      const svg = caps.svg;
      if (!svg?.modes.includes(mode))
        throw new GenerationError(
          this.name,
          "unsupported_format",
          "ZHENZHEN SVG output requires a GPT Image 2.6 model and text input.",
        );
      if (svg.modelRequired && params.svg?.model !== svg.model)
        throw new GenerationError(
          this.name,
          "unsupported_option",
          `ZHENZHEN SVG output requires svg.model="${svg.model}".`,
        );
      if (
        params.svg?.reasoning?.effort &&
        !svg.reasoningEfforts.includes(params.svg.reasoning.effort)
      )
        throw new GenerationError(
          this.name,
          "unsupported_option",
          "ZHENZHEN SVG reasoning effort is not supported.",
        );
    }
    if (params.outputFormat === "gif") {
      if (!gif?.modes.includes(mode)) {
        throw new GenerationError(
          this.name,
          "unsupported_format",
          "ZHENZHEN GIF generation requires a GPT Image 2.6 model and text input without reference images.",
        );
      }
      if (
        gif.requiresAutoSize &&
        (params.size !== undefined ||
          resolveZhenzhenImageOptions(params).resolution !== "auto")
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
    const model = this.nativeModel(params.model);
    const {
      prompt: _prompt,
      metadata: _metadata,
      editMask: _editMask,
      aspectRatioMode: _aspectRatioMode,
      ...options
    } = params;
    return zhenzhenImageRequestSchema.parse({ ...options, model });
  }

  private buildRequest(params: ImageGenerateParams): ZhenzhenImageRequest {
    const model = this.nativeModel(params.model);
    const options = resolveZhenzhenImageOptions({ ...params, model });
    const nativeSize = params.aspectRatioMode ? "auto" : params.size;
    const body: ZhenzhenImageRequest = {
      model,
      prompt: params.prompt,
      n: params.n ?? 1,
      ...(params.inputImages?.length ? { images: params.inputImages } : {}),
    };
    if (getZhenzhenNb3Variant(model)) {
      body.aspect_ratio = params.aspectRatioMode ? "auto" : options.aspectRatio;
      body.resolution = options.resolution.toUpperCase();
      return body;
    }
    if (/^zhenzhen-image-nb-/i.test(model)) {
      body.size = nativeSize ?? options.aspectRatio;
      if (options.resolution !== "auto")
        body.metadata = { resolution: options.resolution };
      return body;
    }
    const isGif = params.outputFormat === "gif";
    if (/lowprice/i.test(model) && !isGif) {
      body.size = nativeSize ?? options.aspectRatio;
      if (options.resolution !== "auto") body.resolution = options.resolution;
    } else if (nativeSize || options.resolution === "auto") {
      body.size = nativeSize ?? "auto";
    } else {
      const { width, height } = getZhenzhenImageDimensions({
        ...params,
        model,
      });
      body.size = `${width}x${height}`;
    }
    if (options.quality !== undefined) body.quality = options.quality;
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

  createPrediction(params: ImageGenerateParams) {
    return this.submitPrediction(params);
  }

  private async submitPrediction(
    initialParams: ImageGenerateParams,
  ): Promise<AsyncImagePrediction> {
    this.validateParams(initialParams);
    const paramsWithDefaults: ImageGenerateParams =
      initialParams.editMask && !initialParams.outputFormat
        ? { ...initialParams, outputFormat: "png" }
        : initialParams;
    const params = {
      ...paramsWithDefaults,
      ...this.outputOptions(paramsWithDefaults),
    };
    const body = this.buildRequest(params);
    if (body.images?.length) {
      const maxBytes =
        getZhenzhenNb3Variant(body.model) === "lowprice"
          ? 10 * 1024 * 1024
          : undefined;
      body.images = await Promise.all(
        body.images.map((source) => this.uploadReference(source, maxBytes)),
      );
    }
    if (params.editMask)
      body.mask_url = await this.uploadReference(
        `data:image/png;base64,${params.editMask.toString("base64")}`,
      );
    return this.submitImageRequest(body);
  }

  async createLayerDecompositionPrediction(
    params: LayerDecompositionProviderParams,
  ): Promise<AsyncLayerDecompositionPrediction> {
    const model = this.nativeModel(params.model);
    const { layerDecompositionOptions: options } =
      getZhenzhenImageCapabilities(model).imageCapabilities;
    if (
      !options ||
      (model.toLowerCase() !== ZHENZHEN_NB3_LAYER_MODEL &&
        model.toLowerCase() !== ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL)
    )
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `Unsupported ZHENZHEN layer model: ${model}.`,
      );
    const { numLayers, seed } = params;
    const layers = params.layers?.map((layer) => layer.trim());
    const prompt = params.prompt?.trim();
    const resolution = params.resolution ?? options.defaultResolution ?? "2k";
    const aspectRatio =
      params.aspectRatio ?? options.defaultAspectRatio ?? "auto";
    const [min, max] = options.numLayersRange ?? [3, 6];
    const invalid = (message: string) =>
      new GenerationError(this.name, "invalid_input", message);
    const validLayerCount = (count: number) =>
      Number.isInteger(count) && count >= min && count <= max;
    if (prompt && prompt.length > (options.maxPromptLength ?? 10_000))
      throw invalid("ZHENZHEN layer prompt must not exceed 10000 characters.");
    if (numLayers !== undefined && !validLayerCount(numLayers))
      throw invalid("ZHENZHEN layer count must be an integer from 3 to 6.");
    if (
      layers !== undefined &&
      (!validLayerCount(layers.length) ||
        layers.some((layer) => !layer || layer.length > 500))
    )
      throw invalid(
        "ZHENZHEN requires 3 to 6 non-empty layer descriptions of at most 500 characters each.",
      );
    if (numLayers !== undefined && layers && numLayers !== layers.length)
      throw invalid(
        "ZHENZHEN layer count must match the number of descriptions.",
      );
    if (!options.resolutions?.includes(resolution))
      throw invalid("ZHENZHEN layer resolution must be 1k, 2k or 4k.");
    if (!options.aspectRatios?.includes(aspectRatio))
      throw invalid("Unsupported ZHENZHEN layer aspect ratio.");
    if (seed !== undefined && !options.supportsSeed)
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "This ZHENZHEN layer model does not support seed.",
      );
    if (
      seed !== undefined &&
      (!Number.isInteger(seed) || seed < 0 || seed > 2_147_483_647)
    )
      throw invalid(
        "ZHENZHEN layer seed must be an integer from 0 to 2147483647.",
      );
    if (
      typeof params.image !== "string" ||
      (!params.image.startsWith("data:image/") && !imageUrl(params.image, true))
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        "ZHENZHEN layer decomposition requires one image.",
      );
    const uploaded = await this.uploadReference(params.image);
    const url = imageUrl(uploaded, true);
    if (!url)
      throw new GenerationError(
        this.name,
        "invalid_input",
        "ZHENZHEN layer decomposition requires a public HTTPS image URL.",
      );
    return this.submitImageRequest({
      model,
      images: [url],
      n: 1,
      metadata: {
        resolution: resolution.toUpperCase(),
        aspect_ratio: aspectRatio,
        ...(layers
          ? {
              layers,
              ...(numLayers !== undefined ? { num_layers: numLayers } : {}),
            }
          : { num_layers: numLayers ?? options.defaultNumLayers ?? 4 }),
      },
      ...(prompt ? { prompt } : {}),
      ...(seed !== undefined ? { seed } : {}),
    });
  }

  private async submitImageRequest(
    body: ZhenzhenImageRequest,
  ): Promise<{ id: string; status: "starting" }> {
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

  private uploadReference(source: string, maxBytes?: number): Promise<string> {
    return uploadZhenzhenReference(source, {
      apiKey: this.apiKey,
      provider: this.name,
      fetchImpl: this.fetchImpl,
      maxBytes,
    });
  }

  async getPrediction(predictionId: string): Promise<AsyncImagePrediction> {
    const { task, status, error } = await this.getImageTask(predictionId);
    return {
      id: predictionId,
      status,
      ...(typeof task.result_url === "string"
        ? { output: task.result_url }
        : {}),
      ...(error !== undefined ? { error } : {}),
    };
  }

  async getLayerDecompositionPrediction(
    predictionId: string,
    signal?: AbortSignal,
  ): Promise<AsyncLayerDecompositionPrediction> {
    const { task, status, error } = await this.getImageTask(
      predictionId,
      signal,
    );
    if (status !== "succeeded")
      return {
        id: predictionId,
        status,
        ...(error !== undefined ? { error } : {}),
      };
    const layers = readDecomposedLayers(task);
    if (layers.length < 2 || layers.length > 50)
      throw new GenerationError(
        this.name,
        "invalid_output",
        `ZHENZHEN returned ${layers.length} valid layers. Expected 2–50.`,
      );
    return { id: predictionId, status, layers };
  }

  private async getImageTask(predictionId: string, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(10_000);
    let body: Record<string, unknown>;
    try {
      const response = await this.fetchImpl(
        `${this.baseUrl}/image/generations/${encodeURIComponent(predictionId)}`,
        {
          headers: { Authorization: `Bearer ${this.apiKey}` },
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          redirect: "error",
        },
      );
      body = await this.readResponse(
        response,
        response.status === 429 || response.status >= 500
          ? "provider_query_unavailable"
          : "provider_query_failed",
      );
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof GenerationError) throw error;
      throw new GenerationError(
        this.name,
        "provider_query_network_error",
        `ZHENZHEN task query failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const task = asRecord(body.data);
    if (!task) {
      throw new GenerationError(
        this.name,
        "provider_query_failed",
        "ZHENZHEN returned an invalid task record.",
      );
    }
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
    const error = task.fail_reason ?? task.error;
    return {
      task,
      status,
      error: typeof error === "string" ? error : undefined,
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
