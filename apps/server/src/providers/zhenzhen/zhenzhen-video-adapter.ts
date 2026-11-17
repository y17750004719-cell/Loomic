import type {
  AsyncVideoPrediction,
  GeneratedVideo,
  VideoGenerateParams,
  VideoModelInfo,
  VideoProvider,
} from "../../generation/types.js";
import { GenerationError } from "../../generation/utils.js";
import {
  readZhenzhenResponse,
  uploadZhenzhenReference,
} from "./zhenzhen-client.js";
import { ZHENZHEN_VIDEO_CONFIG } from "./zhenzhen-config.js";
import { getZhenzhenVideoModel } from "./zhenzhen-video-models.js";

const STATUS_MAP: Record<string, AsyncVideoPrediction["status"]> = {
  NOT_START: "starting",
  SUBMITTED: "starting",
  QUEUED: "starting",
  PENDING: "starting",
  IN_PROGRESS: "processing",
  PROCESSING: "processing",
  SUCCESS: "succeeded",
  SUCCEEDED: "succeeded",
  COMPLETED: "succeeded",
  FAILURE: "failed",
  FAILED: "failed",
  CANCELED: "canceled",
  CANCELLED: "canceled",
};

export class ZhenzhenVideoProvider implements VideoProvider {
  readonly name: string;
  readonly models: readonly VideoModelInfo[];
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly apiKey: string,
    options: {
      name: string;
      models: readonly VideoModelInfo[];
      fetch?: typeof fetch;
    },
  ) {
    this.name = options.name;
    this.models = options.models;
    this.fetchImpl = options.fetch ?? fetch;
  }

  private nativeModel(model: string) {
    return (
      this.models.find((candidate) => candidate.id === model)?.model ?? model
    );
  }

  validateParams(params: VideoGenerateParams): void {
    const model = this.nativeModel(params.model);
    const profile = getZhenzhenVideoModel(model);
    if (!profile)
      throw new GenerationError(
        this.name,
        "invalid_input",
        `ZHENZHEN video model is not supported by this integration: ${model}`,
      );
    if ((params.inputImages?.length ?? 0) > profile.limits.maxInputImages)
      throw new GenerationError(
        this.name,
        "invalid_input",
        `${model} accepts at most ${profile.limits.maxInputImages} reference images.`,
      );
    if (params.inputVideo && !profile.capabilities.videoToVideo)
      throw new GenerationError(
        this.name,
        "invalid_input",
        `${model} does not support reference-video input.`,
      );
    const lowprice = model.toLowerCase().includes("lowprice");
    const frameLowprice = lowprice && !model.includes("1.2");
    if (frameLowprice && params.inputImages?.length === 2)
      throw new GenerationError(
        this.name,
        "invalid_input",
        `${model} accepts 0, 1 or 3 images.`,
      );
    if (
      params.duration !== undefined &&
      !profile.limits.durationMode &&
      !(params.inputVideo && frameLowprice) &&
      !profile.limits.allowedDurations?.includes(params.duration)
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        `${model} supports durations: ${profile.limits.allowedDurations?.join(", ")} seconds.`,
      );
    if (
      params.resolution &&
      !profile.limits.allowedResolutions?.includes(params.resolution)
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        `${model} supports resolutions: ${profile.limits.allowedResolutions?.join(", ")}.`,
      );
    if (
      params.aspectRatio &&
      !profile.limits.allowedAspectRatios?.includes(params.aspectRatio)
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        `${model} supports aspect ratios: ${profile.limits.allowedAspectRatios?.join(", ")}.`,
      );
  }

  async createPrediction(
    params: VideoGenerateParams,
  ): Promise<AsyncVideoPrediction> {
    this.validateParams(params);
    const model = this.nativeModel(params.model);
    const profile = getZhenzhenVideoModel(model);
    if (!profile)
      throw new GenerationError(
        this.name,
        "invalid_input",
        `Unsupported ZHENZHEN video model: ${model}`,
      );
    const lowprice = model.toLowerCase().includes("lowprice");
    const frameLowprice = lowprice && !model.includes("1.2");
    const topLevelOptions =
      lowprice || model.toLowerCase() === "kling-v4-flash";
    const body: Record<string, unknown> = { model, prompt: params.prompt };
    const metadata: Record<string, unknown> = {};
    if (params.inputImages?.length)
      body.images = await Promise.all(
        params.inputImages.map((source) => this.upload(source)),
      );
    if (params.inputVideo)
      metadata.video_url = await this.upload(params.inputVideo);
    if (!profile.limits.durationMode && !(params.inputVideo && frameLowprice))
      body.seconds = String(params.duration ?? profile.limits.defaultDuration);
    const settings = topLevelOptions ? body : metadata;
    if (params.resolution)
      settings.resolution = model.toLowerCase().startsWith("minimax-h3-ow-")
        ? params.resolution === "720p"
          ? "768P"
          : params.resolution.toUpperCase()
        : params.resolution;
    if (params.aspectRatio)
      settings[topLevelOptions ? "aspect_ratio" : "ratio"] = params.aspectRatio;
    if (frameLowprice && params.inputImages?.length === 3)
      body.generation_type = "reference";
    if (
      model.toLowerCase() === "zhenzhen-video-v31-fast" &&
      params.inputImages?.length === 3
    )
      metadata.type = "reference";
    if (Object.keys(metadata).length) body.metadata = metadata;
    // Submission is paid; retries must resume a saved task, never repeat this POST.
    const response = await this.fetchImpl(
      `${ZHENZHEN_VIDEO_CONFIG.baseUrl}/videos`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
        redirect: "error",
      },
    );
    const result = await readZhenzhenResponse(
      response,
      this.apiKey,
      this.name,
      "provider_submit_failed",
    );
    const id = result.id ?? result.task_id;
    if (typeof id !== "string" || !id.trim())
      throw new GenerationError(
        this.name,
        "provider_submit_failed",
        "ZHENZHEN returned no video task ID.",
      );
    return { id, status: "starting" };
  }

  private upload(source: string) {
    return uploadZhenzhenReference(source, {
      apiKey: this.apiKey,
      provider: this.name,
      fetchImpl: this.fetchImpl,
    });
  }

  async getPrediction(predictionId: string): Promise<AsyncVideoPrediction> {
    let response: Response;
    try {
      response = await this.fetchImpl(
        `${ZHENZHEN_VIDEO_CONFIG.baseUrl}/videos/${encodeURIComponent(predictionId)}`,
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
        `ZHENZHEN video query failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const body = await readZhenzhenResponse(
      response,
      this.apiKey,
      this.name,
      response.status === 429 || response.status >= 500
        ? "provider_query_unavailable"
        : "provider_query_failed",
    );
    const task =
      body.data && typeof body.data === "object"
        ? (body.data as Record<string, unknown>)
        : body;
    const status = STATUS_MAP[String(task.status).toUpperCase()];
    if (!status)
      throw new GenerationError(
        this.name,
        "provider_query_failed",
        `ZHENZHEN returned an unknown video task status: ${String(task.status)}`,
      );
    const metadata =
      task.metadata && typeof task.metadata === "object"
        ? (task.metadata as Record<string, unknown>)
        : {};
    const output = task.result_url ?? metadata.url;
    const error =
      task.error && typeof task.error === "object"
        ? (task.error as Record<string, unknown>).message
        : (task.error ?? task.fail_reason);
    return {
      id: predictionId,
      status,
      ...(typeof output === "string" ? { output } : {}),
      ...(typeof error === "string"
        ? { error: error.replaceAll(this.apiKey, "[redacted]") }
        : {}),
      ...(typeof task.progress === "number" ? { progress: task.progress } : {}),
      ...(typeof metadata.width === "number" ? { width: metadata.width } : {}),
      ...(typeof metadata.height === "number"
        ? { height: metadata.height }
        : {}),
      ...(typeof metadata.duration === "number"
        ? { durationSeconds: metadata.duration }
        : {}),
    };
  }

  async generate(_params: VideoGenerateParams): Promise<GeneratedVideo> {
    throw new GenerationError(
      this.name,
      "sync_not_supported",
      "ZHENZHEN requires a background video job.",
    );
  }
}
