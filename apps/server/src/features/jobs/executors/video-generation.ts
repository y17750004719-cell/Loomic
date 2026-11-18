import {
  getVideoProvider,
  resolveVideoProviderName,
} from "../../../generation/providers/registry.js";
import { generateVideo } from "../../../generation/video-generation.js";
import { structuredLogger } from "../../../utils/structured-logger.js";
import { insertGeneratedMedia } from "../../canvas/generated-media-writer.js";
import { restoreJobMedia } from "../../uploads/inline-media.js";
import {
  localAssetUrl,
  readLocalAsset,
  writeLocalAsset,
} from "../../uploads/upload-service.js";
import { type ExecutorContext, registerExecutor } from "../job-executor.js";
import { readMp4Metadata, resolveAsyncVideo } from "./async-video.js";

registerExecutor(
  "video_generation",
  async (jobId, _rawPayload, ctx: ExecutorContext) => {
    const t0 = Date.now();

    const admin = ctx.getAdminClient();
    const { data: jobRow } = await admin
      .from("background_jobs")
      .select(
        "created_by, workspace_id, canvas_id, session_id, payload, attempt_count, vendor_prediction_id, vendor_name, vendor_prediction_created_at, generation_started_at, vendor_output",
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

    const model = payload.model ?? "wan-video/wan-2.6";
    const providerName =
      (jobRow.vendor_name as string | null) ?? resolveVideoProviderName(model);
    const provider = getVideoProvider(providerName);
    const persist = async (fields: Record<string, unknown>) => {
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
      const params = {
        prompt: payload.prompt,
        ...(payload.provider_options
          ? { providerOptions: payload.provider_options }
          : {}),
        model,
        ...(payload.duration != null ? { duration: payload.duration } : {}),
        ...(payload.resolution
          ? {
              resolution: payload.resolution,
            }
          : {}),
        ...(payload.aspect_ratio ? { aspectRatio: payload.aspect_ratio } : {}),
        ...(payload.input_images?.length
          ? { inputImages: payload.input_images }
          : {}),
        ...(payload.input_video ? { inputVideo: payload.input_video } : {}),
        ...(payload.enable_audio != null
          ? { enableAudio: payload.enable_audio }
          : {}),
      };
      let generated =
        provider.createPrediction && provider.getPrediction
          ? await resolveAsyncVideo(provider, params, jobRow, persist)
          : await generateVideo(providerName, params);
      lap("replicate_call_done");

      // Vertex AI returns inline base64 data URIs; Developer API returns HTTP URLs.
      let buffer: Buffer;
      if (generated.url.startsWith("data:")) {
        const commaIdx = generated.url.indexOf(",");
        if (commaIdx === -1)
          throw new Error("Invalid data URI: no comma separator");
        buffer = Buffer.from(generated.url.slice(commaIdx + 1), "base64");
      } else {
        const response = await fetch(generated.url, {
          signal: AbortSignal.timeout(60_000),
        });
        if (!response.ok) {
          throw new Error(
            `Failed to download video: ${response.status} ${response.statusText}`,
          );
        }
        if (!response.body) throw new Error("Video download returned no body");
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            total += value.length;
            if (total > 500 * 1024 * 1024)
              throw new Error("Video download exceeds 500MB");
            chunks.push(value);
          }
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
        buffer = Buffer.concat(chunks);
      }
      generated = { ...generated, ...readMp4Metadata(buffer) };
      if (provider.createPrediction)
        await persist({ download_completed_at: new Date().toISOString() });
      lap("video_download_done");

      const ext = generated.mimeType === "video/webm" ? "webm" : "mp4";
      const objectPath = `${workspaceId}/generated/${jobId}.${ext}`;

      const localMode = ctx.env.authMode === "local";
      if (localMode) {
        try {
          await writeLocalAsset(
            ctx.env.localStorageRoot,
            "project-assets",
            objectPath,
            buffer,
          );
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
      } else {
        const { error: uploadError } = await admin.storage
          .from("project-assets")
          .upload(objectPath, buffer, {
            contentType: generated.mimeType ?? "video/mp4",
            upsert: true,
          });

        if (uploadError) {
          throw new Error(`Storage upload failed: ${uploadError.message}`);
        }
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
            byte_size: buffer.length,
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
