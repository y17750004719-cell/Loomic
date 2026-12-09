import type { MediaPlacementContext } from "@loomic/shared";
import { GenerationError, invokeProvider } from "../../../generation/utils.js";
import { generateVideo } from "../../../generation/video-generation.js";
import {
  fromVideoJobPayload,
  prepareCanonicalVideoRequest,
} from "../../../generation/video-request-service.js";
import {
  localAssetPath,
  writeClaimedAsset,
} from "../../../storage/local-assets.js";
import { structuredLogger } from "../../../utils/structured-logger.js";
import { insertGeneratedMedia } from "../../canvas/generated-media-writer.js";
import { restoreJobMedia } from "../../uploads/inline-media.js";
import {
  localAssetUrl,
  readLocalAsset,
  writeLocalAsset,
} from "../../uploads/upload-service.js";
import { type ExecutorContext, registerExecutor } from "../job-executor.js";
import { remoteCancellation } from "./remote-cancellation.js";
import {
  readMp4FileMetadata,
  readMp4Metadata,
  resolveAsyncVideo,
} from "./async-video.js";

registerExecutor(
  "video_generation",
  async (jobId, _rawPayload, ctx: ExecutorContext) => {
    const t0 = Date.now();

    const admin = ctx.getAdminClient();
    const cancellation = ctx.beginSubmission
      ? remoteCancellation(admin, jobId)
      : undefined;
    const { data: jobRow } = await admin
      .from("background_jobs")
      .select(
        "created_by, workspace_id, canvas_id, session_id, payload, attempt_count, vendor_prediction_id, vendor_name, vendor_prediction_created_at, generation_started_at, vendor_output, vendor_prediction_context, vendor_recovery_key",
      )
      .eq("id", jobId)
      .single();

    if (!jobRow) throw new Error(`Job ${jobId} not found in database`);

    // Build log tag with traceability context: jobId + sessionId (if available)
    const sessionShort =
      (jobRow.session_id as string)?.slice(0, 8) ?? "no-session";
    const tag = `[video-job:${jobId.slice(0, 8)} session:${sessionShort}]`;
    const lap = (label: string) =>
      structuredLogger.info("video_job_step", {
        jobId,
        sessionId: jobRow.session_id,
        label,
        elapsedMs: Date.now() - t0,
      });
    lap("db_fetch");

    const payload = (jobRow.payload ?? {}) as {
      node_id?: string;
      placement?: MediaPlacementContext;
      prompt: string;
      title?: string;
      model?: string;
      duration?: number;
      resolution?: string;
      aspect_ratio?: string;
      input_images?: string[];
      input_video?: string;
      enable_audio?: boolean;
      provider_options?: Record<string, unknown>;
    };

    if (payload.input_images?.length) {
      payload.input_images = await restoreJobMedia(
        payload.input_images,
        ctx.env.localStorageRoot,
        (id) => {
          const row = ctx
            .getAdminClient()
            .database.sqlite.prepare(
              "SELECT data FROM asset_objects WHERE id=?",
            )
            .get(id) as { data: string } | undefined;
          return row ? JSON.parse(row.data) : undefined;
        },
      );
    }
    if (payload.input_video) {
      payload.input_video = await restoreJobMedia(
        payload.input_video,
        ctx.env.localStorageRoot,
        (id) => {
          const row = ctx
            .getAdminClient()
            .database.sqlite.prepare(
              "SELECT data FROM asset_objects WHERE id=?",
            )
            .get(id) as { data: string } | undefined;
          return row ? JSON.parse(row.data) : undefined;
        },
      );
    }
    if (payload.provider_options)
      payload.provider_options = await restoreJobMedia(
        payload.provider_options,
        ctx.env.localStorageRoot,
        (id) => {
          const row = ctx
            .getAdminClient()
            .database.sqlite.prepare(
              "SELECT data FROM asset_objects WHERE id=?",
            )
            .get(id) as { data: string } | undefined;
          return row ? JSON.parse(row.data) : undefined;
        },
      );
    if (typeof payload.prompt !== "string")
      throw new Error(`Job ${jobId} has no prompt in payload`);

    const createdBy: string | null = jobRow.created_by ?? null;
    const workspaceId: string = jobRow.workspace_id ?? jobId;

    const { params, provider, providerName } = prepareCanonicalVideoRequest(
      fromVideoJobPayload(payload),
      undefined,
      (jobRow.vendor_name as string | null) ?? undefined,
    );
    if (ctx.signal) params.signal = ctx.signal;
    const { model } = params;
    const stagePath = `${workspaceId}/generated/${jobId}.mp4`;
    const stagedOutput = "loomic:staged-video";
    const persist = async (fields: Record<string, unknown>) => {
      if (fields.generation_started_at && ctx.beginSubmission) {
        await ctx.beginSubmission(
          providerName,
          provider.recoveryKey,
          Boolean(provider.cancelPrediction),
        );
        return;
      }
      const output = fields.vendor_output as { url?: string } | undefined;
      if (output?.url?.startsWith("data:video/")) {
        if (ctx.assetStorage) {
          const bytes = Buffer.from(
            output.url.slice(output.url.indexOf(",") + 1),
            "base64",
          );
          await ctx.assetStorage.write("project-assets", stagePath, bytes);
          fields.vendor_output = { ...output, url: stagedOutput };
        } else {
          fields.vendor_output = null;
        }
      }
      const { error } = await admin
        .from("background_jobs")
        .update(fields)
        .eq("id", jobId);
      if (error)
        throw Object.assign(
          new Error(`Failed to save video task state: ${error.message}`),
          { code: "job_state_persist_failed" },
        );
    };

    // Renew VT every 120s (roughly half of the 300s video queue VT) to prevent
    // the message from becoming visible during long video generation.
    const VIDEO_VT_SECONDS = 300;
    const heartbeatTimer = setInterval(() => {
      ctx.renewVt(VIDEO_VT_SECONDS);
    }, 120_000);

    try {
      lap("replicate_call_start");
      if (
        (!provider.createPrediction || !provider.getPrediction) &&
        ctx.beginSubmission
      ) {
        if (jobRow.generation_started_at || Number(jobRow.attempt_count) > 1)
          throw new GenerationError(
            providerName,
            "provider_recovery_unavailable",
            "此供应商没有可恢复的视频任务编号，请核对远端记录。",
          );
        await ctx.beginSubmission(
          providerName,
          provider.recoveryKey,
          Boolean(provider.cancelPrediction),
        );
      }
      let generated =
        provider.createPrediction && provider.getPrediction
          ? await resolveAsyncVideo(
              provider,
              params,
              jobRow,
              persist,
              cancellation,
            )
          : await invokeProvider(ctx.signal, () =>
              generateVideo(providerName, params),
            );
      lap("replicate_call_done");

      const ext = generated.mimeType === "video/webm" ? "webm" : "mp4";
      const objectPath = `${workspaceId}/generated/${jobId}.${ext}`;
      const localMode = ctx.env.authMode === "local";
      let bytes = 0;
      let buffer: Buffer | undefined;
      if (generated.url === stagedOutput) {
        if (!ctx.assetStorage) throw new Error("Video staging is unavailable.");
        buffer = await ctx.assetStorage.read("project-assets", stagePath);
      } else if (generated.url.startsWith("data:")) {
        const commaIdx = generated.url.indexOf(",");
        if (commaIdx === -1)
          throw new Error("Invalid data URI: no comma separator");
        buffer = Buffer.from(generated.url.slice(commaIdx + 1), "base64");
      } else {
        const timeout = AbortSignal.timeout(60_000);
        const signal = ctx.signal
          ? AbortSignal.any([ctx.signal, timeout])
          : timeout;
        const response = provider.downloadPrediction
          ? await provider.downloadPrediction(generated.url, signal)
          : await fetch(generated.url, { signal });
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          if (
            [401, 403, 404, 410].includes(response.status) &&
            jobRow.vendor_prediction_id
          )
            await persist({ vendor_output: null });
          throw new Error(
            `Failed to download video: ${response.status} ${response.statusText}`,
          );
        }
        if (!response.body) throw new Error("Video download returned no body");
        const download = boundedVideoDownload(response.body, signal);
        if (localMode) {
          bytes = await writeClaimedAsset(
            admin.database,
            "project-assets",
            objectPath,
            download,
            signal,
          );
        } else {
          const chunks = [];
          for await (const chunk of download) chunks.push(chunk);
          buffer = Buffer.concat(chunks);
        }
      }
      if (buffer) {
        bytes = buffer.length;
        generated = { ...generated, ...readMp4Metadata(buffer) };
      } else {
        const filePath = localAssetPath(
          ctx.env.localStorageRoot,
          "project-assets",
          objectPath,
        );
        generated = { ...generated, ...readMp4FileMetadata(filePath) };
      }
      if (provider.createPrediction)
        await persist({ download_completed_at: new Date().toISOString() });
      await cancellation?.observe("succeeded");
      lap("video_download_done");

      if (buffer && localMode) {
        try {
          await (ctx.assetStorage?.write(
            "project-assets",
            objectPath,
            buffer,
          ) ??
            writeLocalAsset(
              ctx.env.localStorageRoot,
              "project-assets",
              objectPath,
              buffer,
            ));
        } catch (error) {
          if (
            (error as NodeJS.ErrnoException).code !== "EEXIST" ||
            !buffer.equals(
              await readLocalAsset(
                ctx.env.localStorageRoot,
                "project-assets",
                objectPath,
              ),
            )
          )
            throw error;
        }
      } else if (buffer) {
        const { error: uploadError } = await admin.storage
          .from("project-assets")
          .upload(objectPath, buffer, {
            contentType: generated.mimeType ?? "video/mp4",
            upsert: true,
          });
        if (uploadError)
          throw new Error(`Storage upload failed: ${uploadError.message}`);
      }
      lap("storage_upload_done");

      const { data: existingAsset, error: lookupError } = await admin
        .from("asset_objects")
        .select("id")
        .eq("bucket", "project-assets")
        .eq("object_path", objectPath)
        .maybeSingle();
      if (lookupError)
        throw new Error(
          `Failed to look up video asset: ${lookupError.message}`,
        );
      let assetId = existingAsset?.id as string | undefined;
      if (!assetId) {
        const { data: assetRow, error: assetError } = await admin
          .from("asset_objects")
          .insert({
            workspace_id: workspaceId,
            bucket: "project-assets",
            object_path: objectPath,
            mime_type: generated.mimeType ?? "video/mp4",
            byte_size: bytes,
            ...(createdBy ? { created_by: createdBy } : {}),
          })
          .select("id")
          .single();

        if (assetError || !assetRow) {
          throw new Error(
            `Failed to create asset record: ${assetError?.message ?? "unknown error"}`,
          );
        }

        assetId = assetRow.id as string;
      }
      lap("asset_record_done");

      const signedUrl = localMode
        ? localAssetUrl(`http://localhost:${ctx.env.port}`, assetId)
        : await createSignedUrl(admin, objectPath);
      if (!signedUrl) {
        throw new Error("Storage signed URL failed: no URL returned");
      }

      lap("total");
      const mediaResult = {
        asset_id: assetId,
        signed_url: signedUrl,
        object_path: objectPath,
        width: generated.width,
        height: generated.height,
        ...(generated.durationSeconds !== undefined
          ? { duration_seconds: generated.durationSeconds }
          : {}),
        mime_type: generated.mimeType ?? "video/mp4",
        ...(generated.providerMetadata
          ? { provider_metadata: generated.providerMetadata }
          : {}),
      };
      const placement =
        jobRow.canvas_id && !payload.node_id
          ? await insertGeneratedMedia(
              admin,
              jobRow.canvas_id,
              jobId,
              mediaResult,
              payload,
            )
          : {};
      return { ...mediaResult, ...placement };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const wrapped = new Error(
        `Video generation failed for model ${model}: ${detail}`,
      );
      // Preserve the original error code so the worker can distinguish
      // non-retryable errors (e.g. invalid_input) from transient failures.
      (wrapped as Error & { code?: string }).code =
        (err as { code?: string })?.code ?? "executor_error";
      throw wrapped;
    } finally {
      clearInterval(heartbeatTimer);
    }
  },
);

async function createSignedUrl(
  admin: ReturnType<ExecutorContext["getAdminClient"]>,
  objectPath: string,
): Promise<string> {
  const { data, error } = await admin.storage
    .from("project-assets")
    .createSignedUrl(objectPath, 3600);
  if (error || !data?.signedUrl) {
    throw new Error(
      `Storage signed URL failed: ${error?.message ?? "no URL returned"}`,
    );
  }
  return data.signedUrl;
}

async function* boundedVideoDownload(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
) {
  const reader = body.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  let bytes = 0;
  try {
    signal.throwIfAborted();
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) return;
      bytes += value.length;
      if (bytes > 500 * 1024 * 1024)
        throw new Error("Video download exceeds 500MB");
      yield value;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}
