import { readZhenzhenResponse, uploadZhenzhenReference } from "./client.js";
import { ZhenzhenVideoError } from "./errors.js";
import type { VideoProtocol } from "./video-catalog.js";
import {
  buildLegacyVideoRequest,
  buildMotionVideoRequest,
  buildVideoRequest,
} from "./video-request.js";
export { ZhenzhenVideoError } from "./errors.js";
import { getZhenzhenVideoModel } from "./video-models.js";

export type ZhenzhenVideoStatus =
  | "starting"
  | "processing"
  | "succeeded"
  | "failed"
  | "canceled";

export interface ZhenzhenVideoParams {
  prompt: string;
  model: string;
  resolution?: string;
  duration?: number;
  aspectRatio?: string;
  inputImages?: string[];
  inputVideo?: string;
  enableAudio?: boolean;
  providerOptions?: Record<string, unknown>;
}

export interface ZhenzhenVideoPrediction {
  id: string;
  status: ZhenzhenVideoStatus;
  output?: string;
  error?: string;
  progress?: number;
  width?: number;
  height?: number;
  durationSeconds?: number;
  providerMetadata?: Record<string, unknown>;
}

const VIDEO_API_BASE_URL = "https://api.seedance.nz/v1";

const STATUS_MAP: Record<string, ZhenzhenVideoStatus> = {
  NOT_START: "starting",
  SUBMITTED: "starting",
  QUEUED: "starting",
  PENDING: "starting",
  IN_PROGRESS: "processing",
  PROCESSING: "processing",
  RUNNING: "processing",
  STORYBOARDING: "processing",
  CODING: "processing",
  CHECKING: "processing",
  MEDIA_GENERATING: "processing",
  PREVIEW_READY: "processing",
  RENDERING: "processing",
  SUCCESS: "succeeded",
  SUCCEEDED: "succeeded",
  COMPLETED: "succeeded",
  FAILURE: "failed",
  FAILED: "failed",
  CANCELED: "canceled",
  CANCELLED: "canceled",
};

export class ZhenzhenVideoAdapter {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly apiKey: string,
    private readonly name: string,
    private readonly models: readonly { id: string; model: string }[],
    fetchImpl: typeof fetch = fetch,
  ) {
    this.fetchImpl = fetchImpl;
  }

  private nativeModel(model: string) {
    return (
      this.models.find((candidate) => candidate.id === model)?.model ?? model
    );
  }

  validateParams(params: ZhenzhenVideoParams): void {
    const model = this.nativeModel(params.model);
    const profile = getZhenzhenVideoModel(model);
    if (!profile)
      throw new ZhenzhenVideoError(
        this.name,
        "invalid_input",
        `ZHENZHEN video model is not supported by this integration: ${model}`,
      );
    try {
      profile.rules
        ? profile.rules.strategy === "motion"
          ? buildMotionVideoRequest(profile, params)
          : buildVideoRequest(profile, params)
        : buildLegacyVideoRequest(profile, params);
    } catch (error) {
      throw new ZhenzhenVideoError(
        this.name,
        "invalid_input",
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  async createPrediction(
    params: ZhenzhenVideoParams,
  ): Promise<ZhenzhenVideoPrediction> {
    this.validateParams(params);
    const model = this.nativeModel(params.model);
    const profile = getZhenzhenVideoModel(model);
    if (!profile)
      throw new ZhenzhenVideoError(
        this.name,
        "invalid_input",
        `Unsupported ZHENZHEN video model: ${model}`,
      );
    const protocol = profile.rules?.protocol ?? "openai-video";
    const body = profile.rules
      ? profile.rules.strategy === "motion"
        ? buildMotionVideoRequest(profile, params)
        : buildVideoRequest(profile, params)
      : buildLegacyVideoRequest(profile, params);
    await this.uploadBodyMedia(body);
    // Submission is paid; retries must resume a saved task, never repeat this POST.
    const response = await this.fetchImpl(
      `${new URL(submitPath(protocol), VIDEO_API_BASE_URL).href}`,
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
    const recoveryId =
      protocol === "minimax-v2" &&
      !response.ok &&
      [408, 500, 502, 503, 504].includes(response.status)
        ? response.headers.get("X-Task-Id")
        : undefined;
    if (recoveryId)
      return { id: encodeTaskId(protocol, recoveryId), status: "starting" };
    const result = await readZhenzhenResponse(
      response,
      this.apiKey,
      this.name,
      "provider_submit_failed",
    );
    const id = result.id ?? result.task_id;
    if (typeof id !== "string" || !id.trim())
      throw new ZhenzhenVideoError(
        this.name,
        "provider_submit_failed",
        "ZHENZHEN returned no video task ID.",
      );
    return { id: encodeTaskId(protocol, id), status: "starting" };
  }

  private upload(source: string) {
    return uploadZhenzhenReference(source, {
      apiKey: this.apiKey,
      provider: this.name,
      fetchImpl: this.fetchImpl,
    });
  }
  private async uploadBodyMedia(body: Record<string, unknown>) {
    const uploadValue = async (value: unknown): Promise<unknown> =>
      typeof value === "string"
        ? this.upload(value)
        : Array.isArray(value)
          ? Promise.all(value.map(uploadValue))
          : value;
    for (const key of ["images", "image_urls", "video_urls", "audio_url"])
      if (body[key] !== undefined) body[key] = await uploadValue(body[key]);
    const metadata = body.metadata as Record<string, unknown> | undefined;
    for (const key of ["video_url", "audio_url", "audio_urls"])
      if (metadata?.[key] !== undefined)
        metadata[key] = await uploadValue(metadata[key]);
    const content = body.content ?? metadata?.content;
    if (Array.isArray(content))
      for (const item of content) {
        if (item && typeof item === "object")
          for (const key of ["image_url", "video_url", "audio_url"]) {
            const media = item[key];
            if (
              media &&
              typeof media === "object" &&
              typeof media.url === "string"
            )
              media.url = await this.upload(media.url);
          }
      }
  }

  async getPrediction(predictionId: string): Promise<ZhenzhenVideoPrediction> {
    const { protocol, id } = decodeTaskId(predictionId);
    let response: Response;
    try {
      response = await this.fetchImpl(
        new URL(queryPath(protocol, id), VIDEO_API_BASE_URL).href,
        {
          headers: { Authorization: `Bearer ${this.apiKey}` },
          signal: AbortSignal.timeout(10_000),
          redirect: "error",
        },
      );
    } catch (error) {
      throw new ZhenzhenVideoError(
        this.name,
        "provider_query_network_error",
        `ZHENZHEN video query failed: ${(error instanceof Error ? error.message : String(error)).replaceAll(this.apiKey, "[redacted]")}`,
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
      protocol === "minimax-v2" && body.task && typeof body.task === "object"
        ? (body.task as Record<string, unknown>)
        : body.data && typeof body.data === "object"
          ? (body.data as Record<string, unknown>)
          : body;
    const status = STATUS_MAP[String(task.status).toUpperCase()];
    if (!status)
      throw new ZhenzhenVideoError(
        this.name,
        "provider_query_failed",
        `ZHENZHEN returned an unknown video task status: ${String(task.status)}`,
      );
    const metadata =
      task.metadata && typeof task.metadata === "object"
        ? (task.metadata as Record<string, unknown>)
        : {};
    const content =
      task.content && typeof task.content === "object"
        ? (task.content as Record<string, unknown>)
        : {};
    const nestedData =
      task.data && typeof task.data === "object"
        ? (task.data as Record<string, unknown>)
        : {};
    const nestedContent =
      nestedData.content && typeof nestedData.content === "object"
        ? (nestedData.content as Record<string, unknown>)
        : {};
    const output =
      task.result_url ??
      task.video_url ??
      content.url ??
      content.video_url ??
      metadata.url ??
      (Array.isArray(metadata.video_urls)
        ? metadata.video_urls[0]
        : undefined) ??
      (Array.isArray(nestedContent.video_urls)
        ? nestedContent.video_urls[0]
        : undefined);
    const error =
      task.error && typeof task.error === "object"
        ? (task.error as Record<string, unknown>).message
        : (task.error ?? task.fail_reason);
    return {
      id: predictionId,
      status,
      providerMetadata: {
        taskId: id,
        ...Object.fromEntries(
          ["draft_task_id", "draft_cache", "last_frame_url"].flatMap((key) => {
            const value = content[key] ?? nestedContent[key] ?? metadata[key];
            return value === undefined ? [] : [[key, value]];
          }),
        ),
      },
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
}

function submitPath(protocol: VideoProtocol) {
  return protocol === "minimax-v2"
    ? "/v2/video_generation"
    : protocol === "task-video"
      ? "/v1/video/generations"
      : "/v1/videos";
}
function queryPath(protocol: VideoProtocol, id: string) {
  return `${protocol === "minimax-v2" ? "/v2/query/video_generation" : submitPath(protocol)}/${encodeURIComponent(id)}`;
}
function encodeTaskId(protocol: VideoProtocol, id: string) {
  return protocol === "openai-video" ? id : `zz:${protocol}:${id}`;
}
function decodeTaskId(value: string): { protocol: VideoProtocol; id: string } {
  for (const protocol of ["task-video", "minimax-v2"] as const)
    if (value.startsWith(`zz:${protocol}:`))
      return { protocol, id: value.slice(`zz:${protocol}:`.length) };
  return { protocol: "openai-video", id: value };
}
