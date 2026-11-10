import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { AuthenticatedUser, LocalClient } from "../database/user.js";
import { insertVideoElement } from "../features/canvas/canvas-element-writer.js";
import type { JobService } from "../features/jobs/job-service.js";
import type { UploadService } from "../features/uploads/upload-service.js";
import { assertImageOutputFormatSupported } from "../generation/image-generation.js";
import {
  getImageProvider,
  resolveImageProviderName,
} from "../generation/providers/registry.js";
import { downloadImageBuffer } from "../generation/utils.js";
import { structuredLogger } from "../utils/structured-logger.js";
import type {
  PersistImageFn,
  SubmitImageJobFn,
} from "./tools/image-generate.js";
import type { SubmitVideoJobFn } from "./tools/video-generate.js";

export type MediaRun = {
  runId: string;
  signal: AbortSignal;
  accessToken?: string;
  userId?: string;
  canvasId?: string;
  sessionId?: string;
};
export type MediaTaskAdapter = {
  submitImageJob?: SubmitImageJobFn;
  submitVideoJob?: SubmitVideoJobFn;
  persistImage?: PersistImageFn;
};
export type MediaTaskAdapterFactory = (run: MediaRun) => MediaTaskAdapter;

async function downloadGeneratedImage(sourceUrl: string, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await downloadImageBuffer(
        sourceUrl,
        "Failed to download generated image",
        signal,
      );
    } catch (error) {
      signal.throwIfAborted();
      if (attempt === 2 || sourceUrl.startsWith("data:")) throw error;
      await delay(1000 * 2 ** attempt, undefined, { signal });
    }
  }
}

/** Per-run closures retain cancellation and idempotency without transport dependencies. */
export function createMediaTaskAdapterFactory(options: {
  createUserClient?: (accessToken: string) => LocalClient;
  jobService?: JobService;
  uploadService?: UploadService;
  onCanvasSync?: (canvasId: string, runId: string) => void;
}): MediaTaskAdapterFactory {
  return (run) => {
    // Build submitImageJob / submitVideoJob closures for async jobs via the local queue
    let submitImageJob: SubmitImageJobFn | undefined;
    let submitVideoJob: SubmitVideoJobFn | undefined;
    if (
      options.jobService &&
      options.createUserClient &&
      run.accessToken &&
      run.userId
    ) {
      const jobSvc = options.jobService;
      const createClient = options.createUserClient;
      const accessToken = run.accessToken;
      const userId = run.userId;
      const canvasId = run.canvasId;
      const sessionId = run.sessionId;
      const runId = run.runId;

      submitImageJob = async (input) => {
        run.signal.throwIfAborted();
        if (input.outputFormat === "gif") {
          assertImageOutputFormatSupported(
            getImageProvider(resolveImageProviderName(input.model)),
            input,
          );
        }
        const jobT0 = Date.now();
        const jobLap = (label: string, extra?: Record<string, unknown>) => {
          structuredLogger.info("agent_image_job_step", {
            label,
            elapsed_ms: Date.now() - jobT0,
            ...extra,
          });
        };

        // Look up personal workspace directly — the viewer is already
        // bootstrapped from the normal auth flow, so we skip ensureViewer
        // to avoid its strict email validation on the profile schema.
        const client = createClient(accessToken) as LocalClient;
        const { data: ws } = await client
          .from("workspaces")
          .select("id")
          .eq("type", "personal")
          .eq("owner_user_id", userId)
          .limit(1)
          .single();
        if (!ws?.id) throw new Error("No personal workspace found");

        const user: AuthenticatedUser = {
          id: userId,
          accessToken,
          email: "",
          userMetadata: {},
        };

        const workspaceId = ws.id;

        const { title: _title, ...generationInput } = input;
        const idempotencyKey = `${runId}:${createHash("sha256").update(JSON.stringify(generationInput)).digest("hex")}`;

        run.signal.throwIfAborted();
        const job = await jobSvc.createJob(user, {
          idempotencyKey,
          workspaceId,
          ...(canvasId ? { canvasId } : {}),
          ...(sessionId ? { sessionId } : {}),
          jobType: "image_generation",
          payload: {
            prompt: input.prompt,
            title: input.title,
            model: input.model,
            ...(input.inputImages ? { input_images: input.inputImages } : {}),
            quality: input.quality,
            ratio: input.ratio,
            resolution: input.resolution,
            custom_ratio: input.customRatio,
            api_version: input.apiVersion,
            output_format: input.outputFormat,
            provider_options: input.providerOptions,
          },
        });
        jobLap("job_created", {
          jobId: job.id,
          sessionId,
          runId,
        });

        // Let the queued worker continue after the chat tool hands control back.
        const POLL_INTERVAL = 2000;
        const MAX_WAIT = 60_000;
        const start = Date.now();
        let pollCount = 0;

        while (Date.now() - start < MAX_WAIT) {
          await delay(POLL_INTERVAL, undefined, { signal: run.signal });
          pollCount++;

          if (run.signal.aborted) {
            throw new Error("Run was canceled");
          }

          const current = await jobSvc.getJobAdmin(job.id);
          run.signal.throwIfAborted();

          if (current.status === "succeeded" && current.result) {
            const result = current.result as {
              asset_id?: string;
              signed_url?: string;
              object_path?: string;
              width?: number;
              height?: number;
              mime_type?: string;
              canvas_element_id?: string;
            };
            jobLap("job_poll_done", { pollCount, status: "succeeded" });

            return {
              jobId: job.id,
              ...(result.canvas_element_id
                ? { canvasElementId: result.canvas_element_id }
                : {}),
              ...(result.asset_id != null ? { assetId: result.asset_id } : {}),
              imageUrl: result.signed_url ?? "",
              width: result.width ?? 1024,
              height: result.height ?? 1024,
              mimeType: result.mime_type ?? "image/png",
            };
          }

          if (
            current.status === "dead_letter" ||
            current.status === "canceled"
          ) {
            jobLap("job_poll_done", { pollCount, status: current.status });
            return {
              jobId: job.id,
              error: current.error_message ?? `Job ${current.status}`,
            };
          }

          // "failed" with attempts exhausted
          if (
            current.status === "failed" &&
            (current.job_type === "image_generation" ||
              current.attempt_count >= current.max_attempts)
          ) {
            jobLap("job_poll_done", {
              pollCount,
              status: "failed_max_retries",
            });
            return {
              jobId: job.id,
              error: current.error_message ?? "Job failed after max retries",
            };
          }
        }

        jobLap("job_poll_done", { pollCount, status: "background" });
        return {
          jobId: job.id,
          pending: true,
        };
      };

      submitVideoJob = async (input) => {
        run.signal.throwIfAborted();
        const jobT0 = Date.now();
        const jobLap = (label: string, extra?: Record<string, unknown>) => {
          structuredLogger.info("agent_video_job_step", {
            label,
            elapsed_ms: Date.now() - jobT0,
            ...extra,
          });
        };

        const client = createClient(accessToken) as LocalClient;
        const { data: ws } = await client
          .from("workspaces")
          .select("id")
          .eq("type", "personal")
          .eq("owner_user_id", userId)
          .limit(1)
          .single();
        if (!ws?.id) throw new Error("No personal workspace found");

        const user: AuthenticatedUser = {
          id: userId,
          accessToken,
          email: "",
          userMetadata: {},
        };

        const workspaceId = ws.id;

        run.signal.throwIfAborted();
        const job = await jobSvc.createJob(user, {
          workspaceId,
          ...(canvasId ? { canvasId } : {}),
          ...(sessionId ? { sessionId } : {}),
          jobType: "video_generation",
          payload: {
            prompt: input.prompt,
            model: input.model,
            ...(input.title ? { title: input.title } : {}),
            ...(input.duration != null ? { duration: input.duration } : {}),
            ...(input.resolution ? { resolution: input.resolution } : {}),
            ...(input.aspectRatio ? { aspect_ratio: input.aspectRatio } : {}),
            ...(input.inputImages ? { input_images: input.inputImages } : {}),
            ...(input.inputVideo ? { input_video: input.inputVideo } : {}),
            ...(input.enableAudio != null
              ? { enable_audio: input.enableAudio }
              : {}),
          },
        });
        jobLap("job_created", {
          jobId: job.id,
          sessionId,
          runId,
        });

        // Poll until terminal state — video generation is slower.
        // Google Vertex Veo can take 300-500s; 600s gives enough headroom
        // to avoid poll timeout while worker is still processing.
        const POLL_INTERVAL = 3000;
        const MAX_WAIT = 600_000; // 10 minutes
        const start = Date.now();
        let pollCount = 0;

        while (Date.now() - start < MAX_WAIT) {
          await delay(POLL_INTERVAL, undefined, { signal: run.signal });
          pollCount++;

          if (run.signal.aborted) {
            throw new Error("Run was canceled");
          }

          const current = await jobSvc.getJobAdmin(job.id);
          run.signal.throwIfAborted();

          if (current.status === "succeeded" && current.result) {
            const result = current.result as {
              signed_url?: string;
              duration_seconds?: number;
              canvas_element_id?: string;
              width?: number;
              height?: number;
              mime_type?: string;
            };
            jobLap("job_poll_done", { pollCount, status: "succeeded" });

            // Write element directly to canvas (backend-driven insertion)
            let elementId = result.canvas_element_id;
            if (elementId && canvasId) options.onCanvasSync?.(canvasId, runId);
            if (canvasId && result.signed_url && !elementId) {
              try {
                const writerClient = createClient(accessToken) as LocalClient;
                const insertResult = await insertVideoElement(writerClient, {
                  canvasId,
                  jobId: job.id,
                  signedUrl: result.signed_url,
                  width: result.width ?? 1280,
                  height: result.height ?? 720,
                  mimeType: result.mime_type ?? "video/mp4",
                  ...(result.duration_seconds != null
                    ? { durationSeconds: result.duration_seconds }
                    : {}),
                  ...(input.title ? { title: input.title } : {}),
                  prompt: input.prompt,
                });
                elementId = insertResult.elementId;

                // Notify connected frontends to refresh canvas
                options.onCanvasSync?.(canvasId, runId);
                jobLap("canvas_element_inserted", { elementId });
              } catch (insertErr) {
                // Graceful degradation: log error but still return result
                structuredLogger.error("video_job_canvas_insert_failed", {
                  canvasId,
                  error: insertErr,
                });
              }
            }

            return {
              jobId: job.id,
              ...(elementId != null ? { elementId } : {}),
              videoUrl: result.signed_url ?? "",
              width: result.width ?? 1280,
              height: result.height ?? 720,
              mimeType: result.mime_type ?? "video/mp4",
              ...(result.duration_seconds != null
                ? { durationSeconds: result.duration_seconds }
                : {}),
            };
          }

          if (
            current.status === "dead_letter" ||
            current.status === "canceled"
          ) {
            jobLap("job_poll_done", { pollCount, status: current.status });
            return {
              jobId: job.id,
              error: current.error_message ?? `Job ${current.status}`,
            };
          }

          if (
            current.status === "failed" &&
            current.attempt_count >= current.max_attempts
          ) {
            jobLap("job_poll_done", {
              pollCount,
              status: "failed_max_retries",
            });
            return {
              jobId: job.id,
              error: current.error_message ?? "Job failed after max retries",
            };
          }
        }

        jobLap("job_poll_done", { pollCount, status: "timeout" });
        return {
          jobId: job.id,
          error: `Job timed out after ${MAX_WAIT / 1000}s`,
        };
      };
    }

    // Build persistImage closure using the local data client.
    // Client creation is deferred into the closure so it only runs
    // when an image is actually generated (avoids throwing in tests
    // without persistence configured).
    let persistImage:
      | ((
          url: string,
          mime: string,
          prompt: string,
        ) => Promise<{ url: string; assetId: string }>)
      | undefined;
    if (options.createUserClient && run.accessToken) {
      const createClient = options.createUserClient;
      const accessToken = run.accessToken;
      persistImage = async (sourceUrl, mimeType, prompt) => {
        const client = createClient(accessToken) as LocalClient;
        const buffer = await downloadGeneratedImage(sourceUrl, run.signal);
        const ext = mimeType === "image/webp" ? "webp" : "png";
        const slug = prompt
          .slice(0, 40)
          .replace(/[^a-zA-Z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
        const fileName = `gen-${slug}-${Date.now()}.${ext}`;

        let workspaceId: string | undefined;
        if (run.canvasId) {
          const { data: canvas } = await client
            .from("canvases")
            .select("projects!inner(workspace_id)")
            .eq("id", run.canvasId)
            .maybeSingle();
          workspaceId = (
            canvas as { projects?: { workspace_id?: string } } | null
          )?.projects?.workspace_id;
        }
        if (!workspaceId && run.userId) {
          const { data: ws } = await client
            .from("workspaces")
            .select("id")
            .eq("type", "personal")
            .eq("owner_user_id", run.userId)
            .limit(1)
            .maybeSingle();
          workspaceId = ws?.id;
        }
        if (!workspaceId)
          throw new Error("No workspace found for generated image");
        if (!options.uploadService) {
          throw new Error(
            "Upload service is unavailable for generated image persistence",
          );
        }
        run.signal.throwIfAborted();
        const persisted = await options.uploadService.uploadFile(
          {
            id: run.userId ?? "",
            accessToken,
            email: "",
            userMetadata: {},
          },
          {
            bucket: "project-assets",
            fileName,
            fileBuffer: buffer,
            mimeType,
            workspaceId,
          },
        );

        return { url: persisted.url, assetId: persisted.asset.id };
      };
    }

    return {
      ...(submitImageJob ? { submitImageJob } : {}),
      ...(submitVideoJob ? { submitVideoJob } : {}),
      ...(persistImage ? { persistImage } : {}),
    };
  };
}
