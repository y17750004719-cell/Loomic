import { setTimeout as sleep } from "node:timers/promises";
import OpenAI from "openai";
import type { Video } from "openai/resources/videos";

import { redactProviderDetail } from "../../utils/error-sanitizer.js";
import type {
  AsyncVideoPrediction,
  GeneratedVideo,
  VideoGenerateParams,
  VideoModelInfo,
  VideoProvider,
} from "../types.js";
import { GenerationError } from "../utils.js";

export class OpenAIVideoProvider implements VideoProvider {
  readonly recoveryKey: string;
  readonly models: readonly VideoModelInfo[];
  private readonly client: OpenAI;

  constructor(
    private readonly apiKey: string,
    baseURL: string,
    readonly name: string,
    private readonly modelMap: Record<string, string>,
    private readonly options: {
      fetch?: typeof fetch;
      pollIntervalMs?: number;
      timeoutMs?: number;
      providerId?: string;
      connectionId?: string;
      protocol?: string;
    } = {},
  ) {
    const endpoint = new URL(baseURL);
    this.recoveryKey = `${endpoint.origin}${endpoint.pathname.replace(/\/$/, "")}`;
    this.client = new OpenAI({
      apiKey,
      baseURL,
      maxRetries: 0,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    // shortcut: Use Sora request limits for OpenAI-compatible video; other video protocols need native adapters.
    this.models = Object.entries(modelMap).map(([id, model]) => ({
      id,
      model,
      displayName: model,
      description: "OpenAI-compatible video model",
      ...(this.options.providerId
        ? { providerId: this.options.providerId }
        : {}),
      ...(this.options.connectionId
        ? { connectionId: this.options.connectionId }
        : {}),
      ...(this.options.protocol ? { protocol: this.options.protocol } : {}),
      capabilities: {
        textToVideo: true,
        imageToVideo: true,
        videoToVideo: false,
        audio: true,
        audioToggle: false,
      },
      limits: {
        maxDuration: 12,
        allowedDurations: [4, 8, 12],
        defaultDuration: 4,
        allowedResolutions: ["720p"],
        allowedAspectRatios: ["16:9", "9:16"],
        maxResolution: "720p",
        maxInputImages: 1,
      },
    }));
  }

  private buildRequest(params: VideoGenerateParams) {
    const model = this.modelMap[params.model];
    if (!model)
      throw new GenerationError(
        this.name,
        "model_not_found",
        "Unknown configured video model.",
      );
    const duration = params.duration ?? 4;
    const ratio = params.aspectRatio ?? "16:9";
    if (
      ![4, 8, 12].includes(duration) ||
      !["16:9", "9:16"].includes(ratio) ||
      (params.resolution !== undefined && params.resolution !== "720p") ||
      params.inputVideo ||
      (params.inputImages?.length ?? 0) > 1
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        "OpenAI-compatible video supports 4/8/12 seconds, 720p, 16:9 or 9:16, and at most one image reference.",
      );

    return {
      model,
      prompt: params.prompt,
      seconds: String(duration) as "4" | "8" | "12",
      size: (ratio === "9:16" ? "720x1280" : "1280x720") as
        | "720x1280"
        | "1280x720",
      ...(params.inputImages?.[0]
        ? { input_reference: { image_url: params.inputImages[0] } }
        : {}),
    };
  }

  async createPrediction(
    params: VideoGenerateParams,
  ): Promise<AsyncVideoPrediction> {
    const request = this.buildRequest(params);
    const video = await this.client.videos.create(request, {
      signal:
        params.signal ?? AbortSignal.timeout(this.options.timeoutMs ?? 300_000),
    });
    if (!video.id)
      throw new GenerationError(
        this.name,
        "provider_recovery_unavailable",
        "Video response is missing a job ID.",
      );
    return { id: video.id, status: "processing" };
  }

  async getPrediction(
    id: string,
    signal?: AbortSignal,
  ): Promise<AsyncVideoPrediction> {
    let video: Video;
    try {
      video = await this.client.videos.retrieve(id, {
        signal:
          signal ?? AbortSignal.timeout(this.options.timeoutMs ?? 300_000),
      });
    } catch (error) {
      signal?.throwIfAborted();
      const status = (error as { status?: number }).status;
      throw new GenerationError(
        this.name,
        !status || status === 429 || status >= 500
          ? "provider_query_unavailable"
          : "provider_query_failed",
        "Could not query the existing video task.",
      );
    }
    return this.describeVideo(video);
  }

  async downloadPrediction(id: string, signal: AbortSignal) {
    return this.client.videos.downloadContent(id, {}, { signal });
  }

  private describeVideo(video: Video): AsyncVideoPrediction {
    if (!video.id) throw new Error("Video response is missing a job ID.");
    if (video.status === "queued" || video.status === "in_progress")
      return { id: video.id, status: "processing" };
    if (video.status === "failed")
      return {
        id: video.id,
        status: "failed",
        error: this.redact(video.error?.message ?? "Video generation failed."),
      };
    const dimensions = /^(\d{2,5})x(\d{2,5})$/.exec(video.size ?? "");
    const durationSeconds = Number(video.seconds);
    if (
      video.status !== "completed" ||
      !dimensions ||
      !Number.isFinite(durationSeconds) ||
      durationSeconds <= 0
    )
      throw new Error("Invalid video response.");
    return {
      id: video.id,
      status: "succeeded",
      output: video.id,
      width: Number(dimensions[1]),
      height: Number(dimensions[2]),
      durationSeconds,
    };
  }

  private redact(detail: string) {
    return redactProviderDetail(detail.split(this.apiKey).join("[redacted]"));
  }

  async generate(params: VideoGenerateParams): Promise<GeneratedVideo> {
    const request = this.buildRequest(params);
    const timeout = AbortSignal.timeout(this.options.timeoutMs ?? 300_000);
    const signal = params.signal
      ? AbortSignal.any([params.signal, timeout])
      : timeout;
    try {
      let video = this.describeVideo(
        await this.client.videos.create(request, { signal }),
      );
      while (video.status === "processing") {
        await sleep(this.options.pollIntervalMs ?? 5_000, undefined, {
          signal,
        });
        video = this.describeVideo(
          await this.client.videos.retrieve(video.id, { signal }),
        );
      }
      if (video.status === "failed")
        throw new Error(video.error ?? "Video generation failed.");
      const response = await this.downloadPrediction(video.id, signal);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length) throw new Error("Video content is empty.");
      return {
        url: `data:video/mp4;base64,${bytes.toString("base64")}`,
        mimeType: "video/mp4",
        width: video.width ?? 0,
        height: video.height ?? 0,
        durationSeconds: video.durationSeconds ?? 0,
      };
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : "Video generation failed.";
      throw new GenerationError(
        this.name,
        signal.aborted ? "timeout" : "api_error",
        this.redact(detail),
      );
    }
  }
}
