import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  getImageAddon,
  getVideoAddon,
  normalizeAddonImageOptions,
} from "../addons/registry.js";

import {
  applicationErrorCodeSchema,
  applicationErrorResponseSchema,
  normalizeLegacyImageOutputOptions,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";

import type {
  AuthenticatedUser,
  RequestAuthenticator,
} from "../database/user.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import type { JobService } from "../features/jobs/job-service.js";
import { JobServiceError } from "../features/jobs/job-service.js";
import type { UploadService } from "../features/uploads/upload-service.js";
import {
  assertImageOutputFormatSupported,
  generateImage,
} from "../generation/image-generation.js";
import {
  imageRequestFields,
  parseImageRequestOptions,
  validateImageRequestOptions,
} from "../generation/image-request.js";
import {
  getDefaultImageModelId,
  getImageProvider,
  getVideoProvider,
  resolveImageProviderName,
  resolveVideoProviderName,
} from "../generation/providers/registry.js";
import { GenerationError, downloadImageBuffer } from "../generation/utils.js";

const imageDataUrlSchema = z
  .string()
  .regex(
    /^data:image\/(?:png|jpeg|webp|gif|avif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/,
  )
  .refine(
    (value) => value.slice(value.indexOf(",") + 1).length % 4 === 0,
    "Invalid base64 image data",
  )
  .refine((value) => {
    const base64 = value.slice(value.indexOf(",") + 1);
    const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
    return (base64.length * 3) / 4 - padding <= 10 * 1024 * 1024;
  }, "Image exceeds 10MB");

const generateImageRequestSchema = z.preprocess(
  (value) =>
    normalizeLegacyImageOutputOptions(normalizeAddonImageOptions(value)),
  z
    .object({
      prompt: z.string().min(1),
      model: z.string().optional(),
      connectionId: z.string().min(1).optional(),
      ...imageRequestFields,
      inputImages: z.array(imageDataUrlSchema).optional(),
    })
    .strict()
    .superRefine((payload, context) => {
      validateImageRequestOptions(payload, context);
      if (
        !getImageAddon(payload.model) &&
        (payload.inputImages?.length ?? 0) > 16
      )
        context.addIssue({
          code: "custom",
          path: ["inputImages"],
          message:
            "At most 16 reference images are allowed; the selected model may allow fewer.",
        });
    }),
);

const imageClientErrorCodes = new Set([
  "invalid_input",
  "invalid_output",
  "unsupported_option",
  "unsupported_format",
  "model_not_found",
  "provider_not_found",
  "no_output",
  "invalid_gif_size",
  "input_fetch_error",
  "sync_not_supported",
]);

const generateVideoRequestSchema = z
  .object({
    prompt: z.string(),
    model: z.string().optional(),
    duration: z.number().int().min(1).max(600).optional(),
    resolution: z.string().optional(),
    aspectRatio: z.string().optional(),
    providerOptions: z.record(z.string(), z.unknown()).optional(),
    inputImages: z.array(z.string()).max(50).optional(),
    inputVideo: z.string().url().optional(),
    keyframes: z
      .array(
        z.object({
          frame: z.number().min(0),
          image: imageDataUrlSchema,
        }),
      )
      .max(5)
      .optional(),
  })
  .superRefine((payload, context) => {
    if (!getVideoAddon(payload.model)) {
      if (!payload.prompt.trim())
        context.addIssue({
          code: "custom",
          path: ["prompt"],
          message: "Prompt is required.",
        });
      for (const [index, image] of (payload.inputImages ?? []).entries()) {
        const result = imageDataUrlSchema.safeParse(image);
        if (!result.success)
          context.addIssue({
            code: "custom",
            path: ["inputImages", index],
            message: "Use a valid image data URL (up to 10MB).",
          });
      }
      if (
        payload.duration !== undefined &&
        (payload.duration < 3 || payload.duration > 30)
      )
        context.addIssue({
          code: "custom",
          path: ["duration"],
          message: "Duration must be 3–30 seconds.",
        });
    }
    if (
      (payload.inputImages?.length ?? 0) + (payload.keyframes?.length ?? 0) >
      (getVideoAddon(payload.model) ? 50 : 3)
    ) {
      context.addIssue({
        code: "custom",
        message: "At most three video input images are allowed.",
      });
    }
  });

export async function registerGenerateRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    jobService?: JobService;
    uploadService: UploadService;
    viewerService: ViewerService;
  },
) {
  app.post(
    "/api/agent/generate-image",
    { bodyLimit: 50 * 1024 * 1024 },
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user) {
        return reply.code(401).send(
          unauthenticatedErrorResponseSchema.parse({
            error: {
              code: "unauthorized",
              message: "Missing or invalid bearer token.",
            },
          }),
        );
      }

      let payload: z.infer<typeof generateImageRequestSchema>;
      try {
        const body =
          typeof request.body === "object" &&
          request.body !== null &&
          !Array.isArray(request.body)
            ? (request.body as Record<string, unknown>)
            : {};
        payload = generateImageRequestSchema.parse({
          ...body,
          model:
            body.model ??
            getDefaultImageModelId() ??
            "black-forest-labs/flux-kontext-pro",
        });
      } catch (error) {
        return reply.code(400).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "invalid_request",
              message:
                error instanceof z.ZodError
                  ? error.issues.map((issue) => issue.message).join("; ")
                  : "Invalid request body.",
            },
          }),
        );
      }

      const model =
        payload.model ??
        getDefaultImageModelId() ??
        "black-forest-labs/flux-kontext-pro";

      try {
        await options.viewerService.ensureViewer(user);

        const providerName = resolveImageProviderName(
          model,
          payload.connectionId,
        );
        const params = {
          prompt: payload.prompt,
          ...parseImageRequestOptions({ ...payload, model }),
          model,
          ...(payload.outputFormat
            ? { outputFormat: payload.outputFormat }
            : {}),
          ...(payload.providerOptions
            ? { providerOptions: payload.providerOptions }
            : {}),
          ...(payload.inputImages ? { inputImages: payload.inputImages } : {}),
        };
        const provider = getImageProvider(providerName);
        if (provider.createPrediction && provider.getPrediction) {
          if (!options.jobService) {
            return reply.code(503).send({
              error: {
                code: "service_unavailable",
                message: "Background image generation is not available.",
              },
            });
          }
          assertImageOutputFormatSupported(provider, params);
          const viewer = await options.viewerService.ensureViewer(user);
          const job = await options.jobService.createJob(user, {
            workspaceId: viewer.workspace.id,
            jobType: "image_generation",
            payload: {
              prompt: params.prompt,
              model: params.model,
              quality: params.quality,
              ratio: params.ratio,
              resolution: params.resolution,
              custom_ratio: params.customRatio,
              api_version: params.apiVersion,
              output_format: params.outputFormat,
              n: params.n,
              background: params.background,
              output_compression: params.outputCompression,
              complexity: params.complexity,
              moderation: params.moderation,
              frame_count: params.frameCount,
              frame_duration_ms: params.frameDurationMs,
              svg: params.svg,
              provider_options: params.providerOptions,
              ...(params.inputImages?.length
                ? { input_images: params.inputImages }
                : {}),
            },
          });
          return reply.code(202).send({ jobId: job.id });
        }
        const result = await generateImage(providerName, params);

        // Download and persist through the configured upload service.
        const { signedUrl, assetId } = await downloadAndUpload(
          result.url,
          result.mimeType,
          payload.prompt,
          user,
          options,
        );

        return reply.code(200).send({
          url: signedUrl,
          assetId,
          prompt: payload.prompt,
          mimeType: result.mimeType,
          width: result.width,
          height: result.height,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Image generation failed.";
        const errorCode = applicationErrorCodeSchema.safeParse(
          (error as { code?: unknown })?.code,
        );

        if (message.includes("No provider registered")) {
          return reply.code(400).send(
            applicationErrorResponseSchema.parse({
              error: {
                code: "provider_not_configured",
                message: "Image generation is not available.",
              },
            }),
          );
        }

        const statusCode =
          errorCode.success && imageClientErrorCodes.has(errorCode.data)
            ? 400
            : 502;
        return reply.code(statusCode).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: errorCode.success
                ? errorCode.data
                : "provider_generation_failed",
              message,
            },
          }),
        );
      }
    },
  );

  // ── POST /api/agent/generate-video ──────────────────────────
  app.post(
    "/api/agent/generate-video",
    { bodyLimit: 50 * 1024 * 1024 },
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user) {
        return reply.code(401).send(
          unauthenticatedErrorResponseSchema.parse({
            error: {
              code: "unauthorized",
              message: "Missing or invalid bearer token.",
            },
          }),
        );
      }

      let payload: z.infer<typeof generateVideoRequestSchema>;
      try {
        payload = generateVideoRequestSchema.parse(request.body);
      } catch {
        return reply.code(400).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "invalid_request",
              message: "Invalid request body.",
            },
          }),
        );
      }

      if (!options.jobService) {
        return reply.code(503).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "service_unavailable",
              message:
                "Video generation is not available (job service not configured).",
            },
          }),
        );
      }

      const model = payload.model ?? "google-official/veo-3.1-generate-preview";

      try {
        const provider = getVideoAddon(model)
          ? getVideoProvider(resolveVideoProviderName(model))
          : undefined;
        provider?.validateParams?.({
          model,
          prompt: payload.prompt,
          ...(payload.providerOptions
            ? { providerOptions: payload.providerOptions }
            : {}),
          ...(payload.duration != null ? { duration: payload.duration } : {}),
          ...(payload.resolution ? { resolution: payload.resolution } : {}),
          ...(payload.aspectRatio ? { aspectRatio: payload.aspectRatio } : {}),
          inputImages: [
            ...(payload.inputImages ?? []),
            ...(payload.keyframes ?? []).map((keyframe) => keyframe.image),
          ],
          ...(payload.inputVideo ? { inputVideo: payload.inputVideo } : {}),
        });
        const viewer = await options.viewerService.ensureViewer(user);
        const workspaceId = viewer.workspace.id;

        // ── Create job ──
        const job = await options.jobService.createJob(user, {
          workspaceId,
          jobType: "video_generation",
          payload: {
            prompt: payload.prompt,
            ...(payload.providerOptions
              ? { provider_options: payload.providerOptions }
              : {}),
            model,
            ...(payload.duration != null ? { duration: payload.duration } : {}),
            ...(payload.resolution ? { resolution: payload.resolution } : {}),
            ...(payload.aspectRatio
              ? { aspect_ratio: payload.aspectRatio }
              : {}),
            ...(payload.inputImages?.length || payload.keyframes?.length
              ? {
                  input_images: [
                    ...(payload.inputImages ?? []),
                    ...(payload.keyframes ?? [])
                      .slice()
                      .sort((a, b) => a.frame - b.frame)
                      .map((keyframe) => keyframe.image),
                  ],
                }
              : {}),
            ...(payload.inputVideo ? { input_video: payload.inputVideo } : {}),
          },
        });

        if (provider?.createPrediction) {
          return reply.code(202).send({ jobId: job.id });
        }

        // ── Poll until terminal state ──
        const POLL_INTERVAL = 3_000;
        const MAX_WAIT = 300_000; // 5 minutes

        const result = await pollJobUntilDone(
          options.jobService,
          job.id,
          POLL_INTERVAL,
          MAX_WAIT,
        );

        if ("error" in result) {
          return reply.code(502).send(
            applicationErrorResponseSchema.parse({
              error: {
                code: "generation_failed",
                message: result.error,
              },
            }),
          );
        }

        return reply.code(200).send({
          url: result.signed_url,
          assetId: result.asset_id,
          prompt: payload.prompt,
          mimeType: result.mime_type,
          width: result.width,
          height: result.height,
          durationSeconds: result.duration_seconds,
        });
      } catch (error) {
        if (error instanceof JobServiceError) {
          return reply.code(error.statusCode).send(
            applicationErrorResponseSchema.parse({
              error: { code: error.code, message: error.message },
            }),
          );
        }

        const message =
          error instanceof Error ? error.message : "Video generation failed.";

        const status =
          error instanceof GenerationError &&
          imageClientErrorCodes.has(error.code)
            ? 400
            : 502;
        return reply.code(status).send(
          applicationErrorResponseSchema.parse({
            error: {
              code: "generation_failed",
              message,
            },
          }),
        );
      }
    },
  );
}

// ── Job polling helper ──────────────────────────────────────

type VideoJobResult = {
  signed_url: string;
  asset_id: string;
  width: number;
  height: number;
  duration_seconds: number;
  mime_type: string;
};

type PollResult = VideoJobResult | { error: string };

async function pollJobUntilDone(
  jobService: JobService,
  jobId: string,
  pollInterval: number,
  maxWait: number,
): Promise<PollResult> {
  const start = Date.now();

  while (Date.now() - start < maxWait) {
    await delay(pollInterval);

    const current = await jobService.getJobAdmin(jobId);

    if (current.status === "succeeded" && current.result) {
      const r = current.result as Record<string, unknown>;
      return {
        signed_url: (r.signed_url as string) ?? "",
        asset_id: (r.asset_id as string) ?? "",
        width: (r.width as number) ?? 0,
        height: (r.height as number) ?? 0,
        duration_seconds: (r.duration_seconds as number) ?? 0,
        mime_type: (r.mime_type as string) ?? "video/mp4",
      };
    }

    if (current.status === "dead_letter" || current.status === "canceled") {
      return { error: current.error_message ?? `Job ${current.status}` };
    }

    if (
      current.status === "failed" &&
      current.attempt_count >= current.max_attempts
    ) {
      return {
        error: current.error_message ?? "Job failed after max retries",
      };
    }
  }

  return { error: `Job timed out after ${maxWait / 1000}s` };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Image download + upload helper ──────────────────────────

async function downloadAndUpload(
  sourceUrl: string,
  mimeType: string,
  prompt: string,
  user: AuthenticatedUser,
  deps: { uploadService: UploadService; viewerService: ViewerService },
): Promise<{ signedUrl: string; assetId: string }> {
  const buffer = await downloadImageBuffer(
    sourceUrl,
    "Failed to download generated image",
  ).catch((error) => {
    throw Object.assign(
      new Error(
        `图片下载失败：${error instanceof Error ? error.message : String(error)}`,
      ),
      { code: "image_download_failed" },
    );
  });

  const ext =
    mimeType === "image/svg+xml"
      ? "svg"
      : mimeType === "image/gif"
        ? "gif"
        : mimeType === "image/webp"
          ? "webp"
          : mimeType === "image/jpeg"
            ? "jpg"
            : "png";
  const slug =
    prompt
      .slice(0, 40)
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "untitled";
  const fileName = `gen-${slug}-${Date.now()}.${ext}`;

  const viewer = await deps.viewerService.ensureViewer(user);

  const result = await deps.uploadService
    .uploadFile(user, {
      bucket: "project-assets",
      fileName,
      fileBuffer: buffer,
      mimeType,
      workspaceId: viewer.workspace.id,
    })
    .catch((error) => {
      throw Object.assign(
        new Error(
          `图片存储失败：${error instanceof Error ? error.message : String(error)}`,
        ),
        { code: "storage_upload_failed" },
      );
    });

  return { signedUrl: result.url, assetId: result.asset.id };
}
