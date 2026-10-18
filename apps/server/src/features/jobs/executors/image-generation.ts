import { generateImage } from "../../../generation/image-generation.js";
import {
  getDefaultImageModelId,
  resolveImageProviderName,
} from "../../../generation/providers/registry.js";
import type {
  GeneratedImage,
  ImageQuality,
} from "../../../generation/types.js";
import { downloadImageBuffer } from "../../../generation/utils.js";
import { structuredLogger } from "../../../utils/structured-logger.js";
import { applyWatermark } from "../../credits/watermark.js";
// @credits-system — Image generation executor: applies watermark for free-tier users
import { type ExecutorContext, registerExecutor } from "../job-executor.js";

import type { SubscriptionPlan } from "@loomic/shared";

registerExecutor(
  "image_generation",
  async (jobId, _rawPayload, ctx: ExecutorContext) => {
    const t0 = Date.now();

    // Read the full job row including payload from the database.
    // The PGMQ message only contains { job_id, job_type, workspace_id },
    // so we must fetch prompt/model/aspect_ratio from background_jobs.payload.
    const admin = ctx.getAdminClient();
    const { data: jobRow } = await admin
      .from("background_jobs")
      .select("created_by, workspace_id, canvas_id, session_id, payload")
      .eq("id", jobId)
      .single();

    if (!jobRow) throw new Error(`Job ${jobId} not found in database`);

    // Build log tag with traceability context: jobId + sessionId (if available)
    const sessionShort =
      (jobRow.session_id as string)?.slice(0, 8) ?? "no-session";
    const tag = `[image-job:${jobId.slice(0, 8)} session:${sessionShort}]`;
    const lap = (label: string) =>
      structuredLogger.info("image_job_step", {
        jobId,
        sessionId: jobRow.session_id,
        label,
        elapsedMs: Date.now() - t0,
      });
    lap("db_fetch");

    const payload = (jobRow.payload ?? {}) as {
      prompt: string;
      model?: string;
      aspect_ratio?: string;
      title?: string;
      input_images?: string[];
      quality?: string;
    };

    if (!payload.prompt)
      throw new Error(`Job ${jobId} has no prompt in payload`);

    const createdBy: string | null = jobRow.created_by ?? null;
    const workspaceId: string = jobRow.workspace_id ?? jobId;

    // Resolve provider dynamically from model ID via registry
    const model =
      payload.model ??
      getDefaultImageModelId() ??
      "black-forest-labs/flux-kontext-pro";
    const providerName = resolveImageProviderName(model);

    // Renew VT every 60s (half of the 120s image queue VT) to prevent
    // the message from becoming visible while we are still processing.
    const IMAGE_VT_SECONDS = 120;
    const heartbeatTimer = setInterval(() => {
      ctx.renewVt(IMAGE_VT_SECONDS);
    }, 60_000);

    // Log input image format for debugging the data-URI-passthrough pipeline
    if (payload.input_images?.length) {
      const formats = payload.input_images.map((img) =>
        img.startsWith("data:") ? "data-uri" : "url",
      );
      structuredLogger.info("image_job_input_images", {
        jobId,
        formats,
        count: formats.length,
      });
    }

    try {
      // Generate image via the registered provider
      lap(`${providerName}_call_start`);
      let generated: GeneratedImage;
      try {
        generated = await generateImage(providerName, {
          prompt: payload.prompt,
          model,
          ...(payload.aspect_ratio !== undefined
            ? { aspectRatio: payload.aspect_ratio }
            : {}),
          ...(payload.input_images?.length
            ? { inputImages: payload.input_images }
            : {}),
          ...(payload.quality
            ? { quality: payload.quality as ImageQuality }
            : { quality: "hd" }),
        });
      } catch (genError) {
        const detail =
          genError instanceof Error ? genError.message : String(genError);
        const wrapped = new Error(
          `Image generation failed for model ${model}: ${detail}`,
        );
        (wrapped as Error & { code?: string }).code =
          (genError as { code?: string })?.code ?? "executor_error";
        throw wrapped;
      }
      lap(`${providerName}_call_done`);

      // Download the generated image from the provider CDN
      let buffer = await downloadImageBuffer(
        generated.url,
        `Failed to download generated image from ${model}`,
      );
      lap("image_download_done");

      // Apply watermark for free-plan users
      if (workspaceId) {
        try {
          const { data: sub } = await admin
            .from("subscriptions")
            .select("plan")
            .eq("workspace_id", workspaceId)
            .maybeSingle();

          const plan: SubscriptionPlan =
            (sub?.plan as SubscriptionPlan) ?? "free";
          if (plan === "free") {
            buffer = await applyWatermark(
              buffer,
              generated.mimeType ?? "image/png",
            );
            lap("watermark_applied");
          }
        } catch (wmErr) {
          // Non-fatal: log and continue without watermark rather than failing the job
          structuredLogger.warn("image_job_watermark_failed", {
            jobId,
            error: wmErr,
          });
        }
      }

      // Upload to Supabase Storage under the project-assets bucket
      const timestamp = Date.now();
      const objectPath = `${workspaceId}/generated/${timestamp}-${jobId}.png`;

      const { error: uploadError } = await admin.storage
        .from("project-assets")
        .upload(objectPath, buffer, {
          contentType: generated.mimeType ?? "image/png",
          upsert: false,
        });

      if (uploadError) {
        throw new Error(`Storage upload failed: ${uploadError.message}`);
      }
      lap("storage_upload_done");

      // Insert asset_objects record — only include created_by if we have a valid user UUID
      const { data: assetRow, error: assetError } = await admin
        .from("asset_objects")
        .insert({
          workspace_id: workspaceId,
          bucket: "project-assets",
          object_path: objectPath,
          mime_type: generated.mimeType ?? "image/png",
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

      lap("asset_record_done");

      // Generate a short-lived URL for the result consumer. The bucket is
      // private, so getPublicUrl would produce an unusable browser URL.
      const { data: urlData, error: urlError } = await admin.storage
        .from("project-assets")
        .createSignedUrl(objectPath, 3600);
      if (urlError || !urlData?.signedUrl) {
        throw new Error(
          `Storage signed URL failed: ${urlError?.message ?? "no URL returned"}`,
        );
      }

      lap("total");
      return {
        asset_id: (assetRow as { id: string }).id,
        signed_url: urlData.signedUrl,
        object_path: objectPath,
        width: generated.width,
        height: generated.height,
        mime_type: generated.mimeType ?? "image/png",
      };
    } finally {
      clearInterval(heartbeatTimer);
    }
  },
);
