import { tool } from "langchain";
import { z } from "zod";

import {
  type AvailableVideoModel,
  getAvailableVideoModels,
  getVideoProvider,
  resolveVideoProviderName,
} from "../../generation/providers/registry.js";
import type { VideoGenerateParams } from "../../generation/types.js";
import { generateVideo } from "../../generation/video-generation.js";
import { structuredLogger } from "../../utils/structured-logger.js";

const DEFAULT_MODEL = "wan-video/wan-2.6";

// ── Submit function type ───────────────────────────────────────────────────

export type SubmitVideoJobFn = (input: {
  prompt: string;
  model: string;
  duration?: number;
  resolution?: string;
  aspectRatio?: string;
  inputImages?: string[];
  inputVideo?: string;
  enableAudio?: boolean;
  providerOptions?: Record<string, unknown>;
  title?: string;
}) => Promise<{
  jobId: string;
  canvasNodeId?: string;
  canvasInsertError?: string;
  assetId?: string;
  videoUrl?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  mimeType?: string;
  providerMetadata?: Record<string, unknown>;
  error?: string;
}>;

// ── Dynamic schema builder ─────────────────────────────────────────────────

function buildVideoGenerateSchema(models: AvailableVideoModel[]) {
  const modelIds = models.map((m) => m.id);
  const defaultModel = modelIds.includes(DEFAULT_MODEL)
    ? DEFAULT_MODEL
    : (modelIds[0] ?? DEFAULT_MODEL);

  const modelDescription = models.length
    ? `Video model to use. Available:\n${models.map((m) => `- ${m.id}: ${m.description}`).join("\n")}`
    : "Model identifier (no video providers currently registered)";

  const modelField =
    modelIds.length >= 1
      ? z
          .enum(modelIds as [string, ...string[]])
          .default(defaultModel as (typeof modelIds)[number])
          .describe(modelDescription)
      : z.string().default(DEFAULT_MODEL).describe(modelDescription);

  return z.object({
    title: z
      .string()
      .min(1)
      .describe(
        "Short descriptive title for the generated video, used as metadata so the video content is understood without re-analysis (e.g. 'Autumn forest bus scene', '恐龙追逐镜头')",
      ),
    prompt: z
      .string()
      .describe(
        "Detailed video generation prompt. Be specific about motion, camera angles, lighting, mood, action, and scene transitions.",
      ),
    model: modelField,
    duration: z
      .number()
      .int()
      .min(1)
      .max(600)
      .optional()
      .describe(
        "Video duration in seconds. Omit to use the selected model default; omit for automatic-duration models. See model descriptions for allowed durations.",
      ),
    resolution: z
      .string()
      .optional()
      .describe(
        "Output resolution. 720p recommended for balance of quality and speed. 1080p/4k supported by Google Veo official models (8s duration required).",
      ),
    aspectRatio: z
      .string()
      .optional()
      .describe(
        "Video aspect ratio. 16:9 for landscape, 9:16 for portrait/mobile.",
      ),
    inputImages: z
      .array(z.string())
      .max(50)
      .optional()
      .describe(
        "Reference image URLs for image-to-video. First image used as first frame. Only for models with I2V capability.",
      ),
    inputVideo: z
      .string()
      .optional()
      .describe(
        "Source video URL for video-to-video editing. Only for models advertising reference-video input.",
      ),
    providerOptions: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        "Provider-owned fields. Consult the selected model description for the namespace and supported fields; never put model or API credentials here.",
      ),
    enableAudio: z
      .boolean()
      .optional()
      .describe(
        "Generate synchronized audio (dialogue, sound effects, ambient). This option is only sent to models that advertise audio capability.",
      ),
  });
}

// ── Result type ────────────────────────────────────────────────────────────

// Infer input type from schema — includes the new `title` field
type VideoGenerateInput = z.infer<ReturnType<typeof buildVideoGenerateSchema>>;

type VideoGenerateResult = {
  summary: string;
  providerMetadata?: Record<string, unknown>;
  title?: string;
  prompt?: string;
  canvasNodeId?: string;
  canvasInsertError?: string;
  assetId?: string;
  videoUrl?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  error?: string;
  jobId?: string;
  jobType?: "video_generation";
  jobPending?: boolean;
};

// ── Run function ───────────────────────────────────────────────────────────

export async function runVideoGenerate(
  rawInput: VideoGenerateInput,
  submitVideoJob?: SubmitVideoJobFn,
  availableModels = getAvailableVideoModels(),
): Promise<VideoGenerateResult> {
  let input = rawInput;
  const t0 = Date.now();
  const lap = (label: string, extra?: Record<string, unknown>) => {
    structuredLogger.info("video_generate_step", {
      label,
      elapsed_ms: Date.now() - t0,
      ...extra,
    });
  };

  // Filter invalid image references
  if (input.inputImages?.length) {
    const validImages = input.inputImages.filter(
      (img) =>
        img.startsWith("http://") ||
        img.startsWith("https://") ||
        img.startsWith("data:"),
    );
    input = {
      ...input,
      inputImages: validImages.length > 0 ? validImages : undefined,
    };
  }

  const selectedModel = availableModels.find(
    (candidate) => candidate.id === input.model,
  );
  if (!selectedModel) {
    return {
      summary: `Video generation failed: model ${input.model} is not available`,
      error: `Video model is not available: ${input.model}`,
    };
  }

  if (selectedModel.capabilities && selectedModel.limits)
    input = {
      ...input,
      resolution: input.resolution ?? "720p",
      aspectRatio: input.aspectRatio ?? "16:9",
      enableAudio: input.enableAudio ?? true,
    };
  if (
    selectedModel.limits &&
    !selectedModel.limits.durationMode &&
    input.duration === undefined
  )
    input = { ...input, duration: selectedModel.limits.defaultDuration ?? 5 };
  if (!selectedModel.capabilities || !selectedModel.limits) {
    try {
      getVideoProvider(selectedModel.provider).validateParams?.(
        toVideoGenerateParams(input),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        summary: `Video generation failed with model ${input.model}: ${message}`,
        error: message,
      };
    }
  }
  const capabilityError = validateCapabilities(input, selectedModel);
  if (capabilityError) {
    return {
      summary: `Video generation failed with model ${input.model}: ${capabilityError}`,
      error: capabilityError,
    };
  }

  const enableAudio = selectedModel.capabilities
    ? selectedModel.capabilities.audio
      ? input.enableAudio
      : undefined
    : input.enableAudio;

  // Job mode: submit to the local queue and wait for worker
  if (submitVideoJob) {
    try {
      lap("job_submit", { model: input.model });
      const jobResult = await submitVideoJob({
        prompt: input.prompt,
        model: input.model,
        ...(input.duration !== undefined ? { duration: input.duration } : {}),
        ...(input.resolution ? { resolution: input.resolution } : {}),
        ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}),
        ...(input.providerOptions
          ? { providerOptions: input.providerOptions }
          : {}),
        ...(input.inputImages ? { inputImages: input.inputImages } : {}),
        ...(input.inputVideo ? { inputVideo: input.inputVideo } : {}),
        ...(enableAudio != null ? { enableAudio } : {}),
      });

      if (jobResult.error) {
        lap("job_failed", { error: jobResult.error });
        const isTimeout = jobResult.error.includes("timed out");
        return {
          summary: isTimeout
            ? "Video is still being generated by the server. It will automatically appear on the canvas once ready — no action needed from the user."
            : `Video generation failed with model ${input.model}: ${jobResult.error}. Consider trying a different model or simplifying the prompt.`,
          ...(isTimeout ? { jobPending: true } : { error: jobResult.error }),
          // Expose jobId so frontend can poll for late-arriving results
          // (worker may still succeed after agent poll timeout)
          jobId: jobResult.jobId,
          ...(jobResult.canvasNodeId
            ? { canvasNodeId: jobResult.canvasNodeId }
            : {}),
          ...(jobResult.canvasInsertError
            ? { canvasInsertError: jobResult.canvasInsertError }
            : {}),
          jobType: "video_generation" as const,
        };
      }
      lap("job_complete", { jobId: jobResult.jobId });

      const result: VideoGenerateResult = {
        summary: `Generated ${jobResult.durationSeconds ?? input.duration}s video (${jobResult.width ?? 0}x${jobResult.height ?? 0}) via ${input.model}`,
        jobId: jobResult.jobId,
        ...(jobResult.canvasNodeId
          ? { canvasNodeId: jobResult.canvasNodeId }
          : {}),
        ...(jobResult.canvasInsertError
          ? { canvasInsertError: jobResult.canvasInsertError }
          : {}),
        jobType: "video_generation",
        ...(jobResult.assetId ? { assetId: jobResult.assetId } : {}),
        ...(jobResult.providerMetadata
          ? { providerMetadata: jobResult.providerMetadata }
          : {}),
        title: input.title,
        prompt: input.prompt,
        mimeType: jobResult.mimeType ?? "video/mp4",
        ...(jobResult.videoUrl != null ? { videoUrl: jobResult.videoUrl } : {}),
        ...(jobResult.width != null ? { width: jobResult.width } : {}),
        ...(jobResult.height != null ? { height: jobResult.height } : {}),
        ...(jobResult.durationSeconds != null
          ? { durationSeconds: jobResult.durationSeconds }
          : {}),
      };
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        summary: `Video generation failed with model ${input.model}: ${message}`,
        error: message,
      };
    }
  }

  // Direct mode: call provider directly
  try {
    lap("direct_generate_start", { model: input.model });
    const providerName = resolveVideoProviderName(input.model);
    const result = await generateVideo(providerName, {
      prompt: input.prompt,
      model: input.model,
      ...(input.duration !== undefined ? { duration: input.duration } : {}),
      ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}),
      ...(input.providerOptions
        ? { providerOptions: input.providerOptions }
        : {}),
      ...(input.resolution ? { resolution: input.resolution } : {}),
      ...(input.inputImages ? { inputImages: input.inputImages } : {}),
      ...(input.inputVideo ? { inputVideo: input.inputVideo } : {}),
      ...(enableAudio != null ? { enableAudio } : {}),
    });
    lap("direct_generate_done");

    const directResult: VideoGenerateResult = {
      summary: `Generated ${result.durationSeconds}s video (${result.width}x${result.height}) via ${input.model}`,
      title: input.title,
      prompt: input.prompt,
      videoUrl: result.url,
      mimeType: result.mimeType,
      width: result.width,
      height: result.height,
      durationSeconds: result.durationSeconds,
    };
    return directResult;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return {
      summary: `Video generation failed: ${message}`,
      error: message,
    };
  }
}

// ── Tool factory ───────────────────────────────────────────────────────────

export function createVideoGenerateTool(deps?: {
  submitVideoJob?: SubmitVideoJobFn;
  availableModels?: AvailableVideoModel[];
}) {
  const models = deps?.availableModels ?? getAvailableVideoModels();

  const modelSummary = models.length
    ? models.map((m) => `${m.displayName} (${m.id})`).join(", ")
    : "No video models available";

  return tool(
    async (input: VideoGenerateInput) => {
      return await runVideoGenerate(input, deps?.submitVideoJob, models);
    },
    {
      name: "generate_video",
      description: `Generate a video using AI. Available models: ${modelSummary}. Supports text-to-video, image-to-video, and video editing. Returns the generated video URL.`,
      schema: buildVideoGenerateSchema(models),
    },
  );
}

function validateCapabilities(
  input: VideoGenerateInput,
  model: AvailableVideoModel,
): string | undefined {
  if (!model.capabilities || !model.limits) return;
  if (!input.prompt.trim()) return "A video prompt is required";
  if (input.inputImages?.length && !model.capabilities.imageToVideo) {
    return `${model.displayName} does not support image-to-video input`;
  }
  if ((input.inputImages?.length ?? 0) > model.limits.maxInputImages) {
    return `${model.displayName} accepts at most ${model.limits.maxInputImages} input image(s)`;
  }
  if (input.inputVideo && !model.capabilities.videoToVideo) {
    return `${model.displayName} does not support reference-video input`;
  }
  if (
    input.duration !== undefined &&
    input.duration > model.limits.maxDuration &&
    !model.limits.durationMode
  ) {
    return `${model.displayName} supports at most ${model.limits.maxDuration} seconds`;
  }
  if (
    input.duration !== undefined &&
    !model.limits.durationMode &&
    model.limits.allowedDurations &&
    !model.limits.allowedDurations.includes(input.duration)
  ) {
    return `${model.displayName} supports durations: ${model.limits.allowedDurations.join(", ")} seconds`;
  }

  if (
    model.limits.allowedResolutions &&
    input.resolution !== undefined &&
    !model.limits.allowedResolutions.includes(input.resolution)
  )
    return `${model.displayName} supports resolutions: ${model.limits.allowedResolutions.join(", ")}`;
  if (
    model.limits.allowedAspectRatios &&
    input.aspectRatio !== undefined &&
    !model.limits.allowedAspectRatios.includes(input.aspectRatio)
  )
    return `${model.displayName} supports ratios: ${model.limits.allowedAspectRatios.join(", ")}`;
  const requestedResolution =
    input.resolution === "4k" ? "2160p" : input.resolution;
  const resolutionRank = {
    "360p": -1,
    "480p": 0,
    "720p": 1,
    "1080p": 2,
    "2160p": 3,
  } as const;
  if (
    (resolutionRank[requestedResolution as keyof typeof resolutionRank] ?? 0) >
    resolutionRank[model.limits.maxResolution]
  ) {
    return `${model.displayName} supports up to ${model.limits.maxResolution}`;
  }

  return undefined;
}

function toVideoGenerateParams(input: VideoGenerateInput): VideoGenerateParams {
  return {
    model: input.model,
    prompt: input.prompt,
    ...(input.duration !== undefined ? { duration: input.duration } : {}),
    ...(input.resolution !== undefined ? { resolution: input.resolution } : {}),
    ...(input.aspectRatio !== undefined
      ? { aspectRatio: input.aspectRatio }
      : {}),
    ...(input.inputImages !== undefined
      ? { inputImages: input.inputImages }
      : {}),
    ...(input.inputVideo !== undefined ? { inputVideo: input.inputVideo } : {}),
    ...(input.providerOptions
      ? { providerOptions: input.providerOptions }
      : {}),
    ...(input.enableAudio !== undefined
      ? { enableAudio: input.enableAudio }
      : {}),
  };
}
