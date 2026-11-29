import { setTimeout as sleep } from "node:timers/promises";
import OpenAI from "openai";

import { redactProviderDetail } from "../../utils/error-sanitizer.js";
import type {
  GeneratedVideo,
  VideoGenerateParams,
  VideoModelInfo,
  VideoProvider,
} from "../types.js";
import { GenerationError } from "../utils.js";

export class OpenAIVideoProvider implements VideoProvider {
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

  async generate(params: VideoGenerateParams): Promise<GeneratedVideo> {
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

    const signal = AbortSignal.timeout(this.options.timeoutMs ?? 300_000);
    try {
      let video = await this.client.videos.create(
        {
          model,
          prompt: params.prompt,
          seconds: String(duration) as "4" | "8" | "12",
          size: ratio === "9:16" ? "720x1280" : "1280x720",
          ...(params.inputImages?.[0]
            ? { input_reference: { image_url: params.inputImages[0] } }
            : {}),
        },
        { signal },
      );
      while (video.status === "queued" || video.status === "in_progress") {
        if (!video.id) throw new Error("Video response is missing a job ID.");
        await sleep(this.options.pollIntervalMs ?? 5_000, undefined, {
          signal,
        });
        video = await this.client.videos.retrieve(video.id, { signal });
      }
      if (video.status === "failed")
        throw new Error(video.error?.message ?? "Video generation failed.");
      const dimensions = /^(\d{2,5})x(\d{2,5})$/.exec(video.size ?? "");
      const durationSeconds = Number(video.seconds);
      if (
        video.status !== "completed" ||
        !video.id ||
        !dimensions ||
        !Number.isFinite(durationSeconds) ||
        durationSeconds <= 0
      )
        throw new Error("Invalid video response.");
      const response = await this.client.videos.downloadContent(
        video.id,
        {},
        { signal },
      );
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length) throw new Error("Video content is empty.");
      return {
        url: `data:video/mp4;base64,${bytes.toString("base64")}`,
        mimeType: "video/mp4",
        width: Number(dimensions[1]),
        height: Number(dimensions[2]),
        durationSeconds,
      };
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : "Video generation failed.";
      throw new GenerationError(
        this.name,
        signal.aborted ? "timeout" : "api_error",
        redactProviderDetail(detail.split(this.apiKey).join("[redacted]")),
      );
    }
  }
}
