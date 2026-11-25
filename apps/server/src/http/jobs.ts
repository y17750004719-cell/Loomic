import { isDeepStrictEqual } from "node:util";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  getVideoAddon,
  normalizeAddonImageOptions,
} from "../addons/registry.js";

import type { BackgroundJobStatus, BackgroundJobType } from "@loomic/shared";
import {
  applicationErrorResponseSchema,
  createImageJobRequestSchema,
  createVideoJobRequestSchema,
  imageEraseRequestSchema,
  imageToolRequestSchema,
  jobListResponseSchema,
  jobResponseSchema,
  storedImageToolRequestSchema,
  unauthenticatedErrorResponseSchema,
} from "@loomic/shared";

import type { ServerEnv } from "../config/env.js";
import type { LocalClient, RequestAuthenticator } from "../database/user.js";
import type { ViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import { CanvasServiceError } from "../features/canvas/canvas-service-error.js";
import type { WorkflowCanvasService } from "../features/canvas/workflow-canvas-service.js";
import {
  eraseProvider,
  readEraseAssets,
  readImageToolAsset,
  validateRegionEditAssets,
} from "../features/jobs/image-erase.js";
import {
  type JobService,
  JobServiceError,
} from "../features/jobs/job-service.js";
import type { SettingsService } from "../features/settings/settings-service.js";

import { assertImageOutputFormatSupported } from "../generation/image-generation.js";
import { parseImageRequestOptions } from "../generation/image-request.js";
import {
  getDefaultImageModelId,
  getImageProvider,
  getVideoProvider,
  resolveImageProviderName,
  resolveVideoProviderName,
} from "../generation/providers/registry.js";

export async function registerJobRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    jobService: JobService;
    viewerService: ViewerService;
    erase?: {
      env: ServerEnv;
      createUserClient: (accessToken: string) => LocalClient;
      canvasService: WorkflowCanvasService;
      settingsService: Pick<SettingsService, "getWorkspaceSettings">;
    };
  },
) {
  const erase = options.erase;
  if (erase) {
    const submitRegionEdit = async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthenticated(reply);
        const payload =
          request.routeOptions.url === "/api/jobs/image-erase"
            ? {
                ...imageEraseRequestSchema.parse(request.body),
                operation: "erase" as const,
              }
            : imageToolRequestSchema.parse(request.body);
        const label = { cutout: "抠图", erase: "擦除", repaint: "重绘" }[
          payload.operation
        ];
        const canvas = await erase.canvasService.getCanvas(
          user,
          payload.canvasId,
        );
        const { workspace } = await options.viewerService.ensureViewer(user);
        const client = erase.createUserClient(user.accessToken);
        const idempotencyKey = `${payload.operation}:${payload.requestId}`;
        const { data: previous, error: lookupError } = await client
          .from("background_jobs")
          .select("id, payload")
          .eq("workspace_id", workspace.id)
          .eq("canvas_id", canvas.id)
          .eq("created_by", user.id)
          .eq("job_type", "image_generation")
          .eq("idempotency_key", idempotencyKey)
          .maybeSingle();
        if (lookupError)
          throw new Error("Unable to check image region edit receipt.");
        if (previous) {
          const saved = storedImageToolRequestSchema.safeParse(
            (previous.payload as { region_edit?: unknown } | null)?.region_edit,
          );
          if (!saved.success || !isDeepStrictEqual(saved.data, payload)) {
            throw new JobServiceError(
              "job_create_failed",
              "运行请求与已有请求冲突。",
              409,
            );
          }
          const job = await options.jobService.getJob(user, previous.id);
          return reply.code(201).send(jobResponseSchema.parse({ job }));
        }
        const source = canvas.content.nodes.find(
          (node) => node.id === payload.sourceNodeId,
        );
        const sourceNodes =
          source?.type === "image-preview"
            ? canvas.content.edges
                .filter((edge) => edge.target === source.id)
                .map((edge) =>
                  canvas.content.nodes.find((node) => node.id === edge.source),
                )
            : [source];
        const settings = await erase.settingsService.getWorkspaceSettings(
          user,
          workspace.id,
        );
        const bound =
          canvas.content.actions?.[payload.operation] ??
          settings.imageActions?.[payload.operation];
        if (
          bound?.type !== "model" ||
          bound.connectionId !== payload.binding.connectionId ||
          bound.modelId !== payload.binding.modelId ||
          !sourceNodes.some((node) =>
            node?.type === "image-input"
              ? node.data.assetId === payload.imageAssetId
              : node?.type !== "video-generator" &&
                node?.data.outputs?.some(
                  (output) =>
                    output.id === node.data.currentOutputId &&
                    output.assetId === payload.imageAssetId &&
                    output.mimeType.startsWith("image/"),
                ),
          )
        ) {
          throw new JobServiceError(
            "job_create_failed",
            `原图或${label}绑定已经改变，请重新打开${label}。`,
            409,
          );
        }
        if (canvas.content.nodes.length >= 500) {
          throw new JobServiceError(
            "job_create_failed",
            "画布最多容纳 500 个节点。",
            409,
          );
        }
        const { model } = eraseProvider(
          erase.env,
          payload.binding,
          payload.operation,
        );
        const scope = { workspaceId: workspace.id, userId: user.id };
        if (payload.operation === "cutout")
          await readImageToolAsset(
            client,
            erase.env,
            payload.imageAssetId,
            scope,
          );
        else
          await validateRegionEditAssets(
            ...(await readEraseAssets(client, erase.env, payload, scope)),
          );
        const job = await options.jobService.createJob(user, {
          workspaceId: workspace.id,
          projectId: canvas.projectId,
          canvasId: canvas.id,
          jobType: "image_generation",
          idempotencyKey,
          strictIdempotency: true,
          payload: { model, region_edit: payload },
        });
        return reply.code(201).send(jobResponseSchema.parse({ job }));
      } catch (error) {
        if (isZodError(error))
          return reply
            .code(400)
            .send({ message: "Invalid image region edit request" });
        if (error instanceof CanvasServiceError)
          return reply.code(error.statusCode).send({ message: error.message });
        return sendJobError(error, reply, "job_create_failed");
      }
    };
    app.post("/api/jobs/image-erase", submitRegionEdit);
    app.post("/api/jobs/image-region-edit", submitRegionEdit);
  }

  // POST /api/jobs/image-generation — create image generation job
  app.post(
    "/api/jobs/image-generation",
    { bodyLimit: 32 * 1024 * 1024 },
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthenticated(reply);

        const payload = createImageJobRequestSchema.parse(
          normalizeAddonImageOptions(request.body, true),
        );
        const model = payload.model ?? getDefaultImageModelId();
        let imageOptions: ReturnType<typeof parseImageRequestOptions>;
        try {
          imageOptions = parseImageRequestOptions({
            model,
            quality: payload.quality,
            thinkingLevel: payload.thinking_level,
            resolution: payload.resolution,
            inputImages: payload.input_images,
            ...(payload.aspect_ratio
              ? { ratio: "custom", customRatio: payload.aspect_ratio }
              : {}),
            outputFormat: payload.output_format,
            n: payload.n,
            background: payload.background,
            outputCompression: payload.output_compression,
            complexity: payload.complexity,
            moderation: payload.moderation,
            frameCount: payload.frame_count,
            frameDurationMs: payload.frame_duration_ms,
            svg: payload.svg,
            providerOptions: payload.provider_options,
          });
          if (!model)
            throw new Error("No image generation model is configured.");
          const provider = getImageProvider(resolveImageProviderName(model));
          assertImageOutputFormatSupported(provider, {
            ...imageOptions,
            model,
            prompt: payload.prompt,
            ...(payload.input_images?.length
              ? { inputImages: payload.input_images }
              : {}),
          });
        } catch (error) {
          if (isZodError(error)) throw error;
          return reply.code(400).send(
            applicationErrorResponseSchema.parse({
              error: {
                code: "invalid_request",
                message:
                  error instanceof Error
                    ? error.message
                    : "Invalid image options.",
              },
            }),
          );
        }
        const viewer = await options.viewerService.ensureViewer(user);

        const job = await options.jobService.createJob(user, {
          ...(payload.idempotency_key
            ? { idempotencyKey: payload.idempotency_key }
            : {}),
          workspaceId: viewer.workspace.id,
          ...(payload.project_id !== undefined
            ? { projectId: payload.project_id }
            : {}),
          ...(payload.canvas_id !== undefined
            ? { canvasId: payload.canvas_id }
            : {}),
          ...(payload.session_id !== undefined
            ? { sessionId: payload.session_id }
            : {}),
          ...(payload.thread_id !== undefined
            ? { threadId: payload.thread_id }
            : {}),
          jobType: "image_generation",
          payload: {
            prompt: payload.prompt,
            ...(model !== undefined ? { model } : {}),
            quality: imageOptions.quality,
            ...(imageOptions.thinkingLevel !== undefined
              ? { thinking_level: imageOptions.thinkingLevel }
              : {}),
            resolution: imageOptions.resolution,
            ...(payload.aspect_ratio !== undefined
              ? { aspect_ratio: payload.aspect_ratio }
              : {}),
            ...(payload.output_format !== undefined
              ? { output_format: imageOptions.outputFormat }
              : {}),
            ...(imageOptions.n !== undefined ? { n: imageOptions.n } : {}),
            ...(imageOptions.background !== undefined
              ? { background: imageOptions.background }
              : {}),
            ...(imageOptions.outputCompression !== undefined
              ? { output_compression: imageOptions.outputCompression }
              : {}),
            ...(imageOptions.complexity !== undefined
              ? { complexity: imageOptions.complexity }
              : {}),
            ...(imageOptions.moderation !== undefined
              ? { moderation: imageOptions.moderation }
              : {}),
            ...(imageOptions.frameCount !== undefined
              ? { frame_count: imageOptions.frameCount }
              : {}),
            ...(imageOptions.frameDurationMs !== undefined
              ? { frame_duration_ms: imageOptions.frameDurationMs }
              : {}),
            ...(imageOptions.svg !== undefined
              ? { svg: imageOptions.svg }
              : {}),
            ...(imageOptions.providerOptions !== undefined
              ? { provider_options: imageOptions.providerOptions }
              : {}),
            ...(payload.input_images !== undefined
              ? { input_images: payload.input_images }
              : {}),
            ...(payload.node_id !== undefined
              ? { node_id: payload.node_id }
              : {}),
          },
        });

        return reply.code(201).send(jobResponseSchema.parse({ job }));
      } catch (error) {
        if (isZodError(error)) {
          return reply
            .code(400)
            .send({ issues: error.issues, message: "Invalid request body" });
        }
        return sendJobError(error, reply, "job_create_failed");
      }
    },
  );

  // POST /api/jobs/video-generation — create video generation job
  app.post(
    "/api/jobs/video-generation",
    { bodyLimit: 32 * 1024 * 1024 },
    async (request, reply) => {
      try {
        const user = await options.auth.authenticate(request);
        if (!user) return sendUnauthenticated(reply);

        const payload = createVideoJobRequestSchema.parse(request.body);
        if (getVideoAddon(payload.model) && payload.model) {
          try {
            getVideoProvider(
              resolveVideoProviderName(payload.model),
            ).validateParams?.({
              model: payload.model,
              prompt: payload.prompt,
              ...(payload.duration !== undefined
                ? { duration: payload.duration }
                : {}),
              ...(payload.resolution ? { resolution: payload.resolution } : {}),
              ...(payload.aspect_ratio
                ? { aspectRatio: payload.aspect_ratio }
                : {}),
              ...(payload.input_images
                ? { inputImages: payload.input_images }
                : {}),
              ...(payload.input_video
                ? { inputVideo: payload.input_video }
                : {}),
              ...(payload.provider_options
                ? { providerOptions: payload.provider_options }
                : {}),
              ...(payload.enable_audio !== undefined
                ? { enableAudio: payload.enable_audio }
                : {}),
            });
          } catch (error) {
            return reply.code(400).send({
              error: {
                code: "invalid_request",
                message:
                  error instanceof Error
                    ? error.message
                    : "Invalid provider fields.",
              },
            });
          }
        } else if (!payload.prompt.trim())
          return reply.code(400).send({
            error: {
              code: "invalid_request",
              message: "Prompt is required.",
            },
          });
        const viewer = await options.viewerService.ensureViewer(user);

        const job = await options.jobService.createJob(user, {
          ...(payload.idempotency_key
            ? { idempotencyKey: payload.idempotency_key }
            : {}),
          workspaceId: viewer.workspace.id,
          ...(payload.project_id !== undefined
            ? { projectId: payload.project_id }
            : {}),
          ...(payload.canvas_id !== undefined
            ? { canvasId: payload.canvas_id }
            : {}),
          ...(payload.session_id !== undefined
            ? { sessionId: payload.session_id }
            : {}),
          ...(payload.thread_id !== undefined
            ? { threadId: payload.thread_id }
            : {}),
          jobType: "video_generation",
          payload: {
            ...(payload.node_id ? { node_id: payload.node_id } : {}),
            prompt: payload.prompt,
            ...(payload.model !== undefined ? { model: payload.model } : {}),
            ...(payload.duration !== undefined
              ? { duration: payload.duration }
              : {}),
            ...(payload.resolution !== undefined
              ? { resolution: payload.resolution }
              : {}),
            ...(payload.aspect_ratio !== undefined
              ? { aspect_ratio: payload.aspect_ratio }
              : {}),
            ...(payload.input_images !== undefined
              ? { input_images: payload.input_images }
              : {}),
            ...(payload.input_video !== undefined
              ? { input_video: payload.input_video }
              : {}),
            ...(payload.provider_options
              ? { provider_options: payload.provider_options }
              : {}),
            ...(payload.enable_audio !== undefined
              ? { enable_audio: payload.enable_audio }
              : {}),
          },
        });

        return reply.code(201).send(jobResponseSchema.parse({ job }));
      } catch (error) {
        if (isZodError(error)) {
          return reply
            .code(400)
            .send({ issues: error.issues, message: "Invalid request body" });
        }
        return sendJobError(error, reply, "job_create_failed");
      }
    },
  );

  // GET /api/jobs/:jobId — get job status
  app.get("/api/jobs/:jobId", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const { jobId } = request.params as { jobId: string };
      const job = await options.jobService.getJob(user, jobId);

      return reply.code(200).send(jobResponseSchema.parse({ job }));
    } catch (error) {
      return sendJobError(error, reply, "job_query_failed");
    }
  });

  // GET /api/jobs — list jobs
  app.get("/api/jobs", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const query = request.query as { status?: string; job_type?: string };
      const filters: {
        status?: BackgroundJobStatus;
        jobType?: BackgroundJobType;
      } = {};
      if (query.status) filters.status = query.status as BackgroundJobStatus;
      if (query.job_type) filters.jobType = query.job_type as BackgroundJobType;
      const jobs = await options.jobService.listJobs(user, filters);

      return reply.code(200).send(jobListResponseSchema.parse({ jobs }));
    } catch (error) {
      return sendJobError(error, reply, "job_query_failed");
    }
  });

  // POST /api/jobs/:jobId/cancel — cancel job
  app.post("/api/jobs/:jobId/cancel", async (request, reply) => {
    try {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthenticated(reply);

      const { jobId } = request.params as { jobId: string };
      const job = await options.jobService.cancelJob(user, jobId);

      return reply.code(200).send(jobResponseSchema.parse({ job }));
    } catch (error) {
      return sendJobError(error, reply, "job_cancel_failed");
    }
  });
}

function sendUnauthenticated(reply: FastifyReply) {
  return reply.code(401).send(
    unauthenticatedErrorResponseSchema.parse({
      error: {
        code: "unauthorized",
        message: "Missing or invalid bearer token.",
      },
    }),
  );
}

type JobErrorFallbackCode =
  | "job_not_found"
  | "job_create_failed"
  | "job_query_failed"
  | "job_cancel_failed";

function sendJobError(
  error: unknown,
  reply: FastifyReply,
  fallbackCode: JobErrorFallbackCode,
) {
  if (error instanceof JobServiceError) {
    return reply.code(error.statusCode).send(
      applicationErrorResponseSchema.parse({
        error: { code: error.code, message: error.message },
      }),
    );
  }
  return reply.code(500).send(
    applicationErrorResponseSchema.parse({
      error: {
        code: fallbackCode,
        message: "An unexpected error occurred.",
      },
    }),
  );
}

function isZodError(
  error: unknown,
): error is { issues: unknown[]; name: string } {
  return (
    error instanceof Error &&
    error.name === "ZodError" &&
    "issues" in error &&
    Array.isArray(error.issues)
  );
}
