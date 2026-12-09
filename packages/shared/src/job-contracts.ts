import { z } from "zod";
import { canvasVisibleBoundsSchema } from "./contracts.js";
import { canonicalImageJobFields } from "./image-request.js";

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

// --- Enums ---

export const backgroundJobStatusSchema = z.enum([
  "queued",
  "running",
  "succeeded",
  "failed",
  "canceled",
  "dead_letter",
]);
export type BackgroundJobStatus = z.infer<typeof backgroundJobStatusSchema>;

export const backgroundJobTypeSchema = z.enum([
  "image_generation",
  "video_generation",
  "workflow_run",
]);
export type BackgroundJobType = z.infer<typeof backgroundJobTypeSchema>;

const imageOutputPayloadFields = {
  n: z.number().int().min(1).max(10).optional(),
  background: z.enum(["auto", "opaque", "transparent"]).optional(),
  output_compression: z.number().int().min(0).max(100).optional(),
  complexity: z.enum(["low", "medium", "high"]).optional(),
  moderation: z.enum(["auto", "low"]).optional(),
  frame_count: z.number().int().min(2).max(16).optional(),
  frame_duration_ms: z.number().int().min(20).optional(),
  svg: z
    .object({
      model: z.string().min(1).optional(),
      reasoning: z
        .object({
          effort: z
            .enum(["none", "minimal", "low", "medium", "high", "xhigh", "max"])
            .optional(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .optional(),
};

// --- Payloads ---

export const mediaPlacementContextSchema = z
  .object({
    run_id: z.string().min(1).max(200).optional(),
    reference_asset_ids: z.array(z.string().min(1).max(200)).max(32).optional(),
    visible_bounds: canvasVisibleBoundsSchema.optional(),
  })
  .strict();
export type MediaPlacementContext = z.infer<typeof mediaPlacementContextSchema>;

export const imageGenerationPayloadSchema = z
  .object({
    project_id: z.string().uuid().optional(),
    canvas_id: z.string().uuid().optional(),
    idempotency_key: z.string().min(1).max(200).optional(),
    prompt: z.string().min(1),
    model: z.string().optional(),
    title: z.string().optional(),
    quality: z.string().optional(),
    thinking_level: z.enum(["minimal", "medium", "high"]).optional(),
    ...canonicalImageJobFields,
    output_format: z.enum(["png", "jpg", "webp", "gif", "svg"]).optional(),
    ...imageOutputPayloadFields,
    input_images: z.array(imageDataUrlSchema).max(16).optional(),
    node_id: z.string().min(1).max(200).optional(),
    layer_decomposition: z.unknown().optional(),
    region_edit: z.unknown().optional(),
    placement: mediaPlacementContextSchema.optional(),
  })
  .strict();
export type ImageGenerationPayload = z.infer<
  typeof imageGenerationPayloadSchema
>;

export const videoGenerationPayloadSchema = z.object({
  placement: mediaPlacementContextSchema.optional(),
  node_id: z.string().min(1).max(200).optional(),
  prompt: z.string(),
  model: z.string().optional(),
  duration: z.number().int().optional(),
  resolution: z.string().optional(),
  aspect_ratio: z.string().optional(),
  input_images: z.array(z.string()).optional(),
  input_video: z.string().optional(),
  enable_audio: z.boolean().optional(),
  provider_options: z.record(z.string(), z.unknown()).optional(),
});
export type VideoGenerationPayload = z.infer<
  typeof videoGenerationPayloadSchema
>;

export const createVideoJobRequestSchema = z.object({
  node_id: z.string().min(1).max(200).optional(),
  idempotency_key: z.string().min(1).max(200).optional(),
  project_id: z.string().uuid().optional(),
  canvas_id: z.string().uuid().optional(),
  session_id: z.string().uuid().optional(),
  thread_id: z.string().optional(),
  prompt: z.string(),
  model: z.string().optional(),
  duration: z.number().int().optional(),
  resolution: z.string().optional(),
  aspect_ratio: z.string().optional(),
  input_images: z.array(z.string()).optional(),
  input_video: z.string().optional(),
  enable_audio: z.boolean().optional(),
  provider_options: z.record(z.string(), z.unknown()).optional(),
});
export type CreateVideoJobRequest = z.infer<typeof createVideoJobRequestSchema>;

// --- Job entity ---

export const backgroundJobSchema = z.object({
  id: z.string().uuid(),
  workspace_id: z.string().uuid(),
  project_id: z.string().uuid().nullable(),
  canvas_id: z.string().uuid().nullable(),
  session_id: z.string().uuid().nullable(),
  thread_id: z.string().nullable(),
  queue_name: z.string(),
  job_type: backgroundJobTypeSchema,
  status: backgroundJobStatusSchema,
  payload: z.record(z.string(), z.unknown()),
  result: z.record(z.string(), z.unknown()).nullable(),
  error_code: z.string().nullable(),
  error_message: z.string().nullable(),
  attempt_count: z.number().int(),
  max_attempts: z.number().int(),
  created_by: z.string().uuid(),
  created_at: z.string(),
  updated_at: z.string(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  failed_at: z.string().nullable(),
  canceled_at: z.string().nullable(),
  vendor_prediction_id: z.string().nullable().optional(),
  vendor_name: z.string().nullable().optional(),
  remote_cancel_status: z
    .enum(["pending", "confirmed", "rejected", "local_stop"])
    .optional(),
  generation_completed_at: z.string().nullable().optional(),
  download_completed_at: z.string().nullable().optional(),
});
export type BackgroundJob = z.infer<typeof backgroundJobSchema>;

export const imageGenerationFailureMode = "fail" as const;

export function isJobTerminal(
  job: {
    status: unknown;
    job_type?: unknown;
    attempt_count?: unknown;
    max_attempts?: unknown;
  },
  failureMode: "fail" | "retry" = job.job_type === "image_generation"
    ? imageGenerationFailureMode
    : "retry",
): boolean {
  return (
    job.status === "succeeded" ||
    job.status === "canceled" ||
    job.status === "dead_letter" ||
    (job.status === "failed" &&
      (failureMode === "fail" ||
        (typeof job.attempt_count === "number" &&
          typeof job.max_attempts === "number" &&
          job.attempt_count >= job.max_attempts)))
  );
}

// --- API Request schemas ---

export const createImageJobRequestSchema = z
  .object({
    project_id: z.string().uuid().optional(),
    canvas_id: z.string().uuid().optional(),
    session_id: z.string().uuid().optional(),
    thread_id: z.string().optional(),
    prompt: z.string().min(1),
    model: z.string().optional(),
    quality: z.string().optional(),
    thinking_level: z.enum(["minimal", "medium", "high"]).optional(),
    ...canonicalImageJobFields,
    output_format: z.enum(["png", "jpg", "webp", "gif", "svg"]).optional(),
    ...imageOutputPayloadFields,
    input_images: z.array(imageDataUrlSchema).max(16).optional(),
    node_id: z.string().min(1).max(200).optional(),
    idempotency_key: z.string().min(1).max(200).optional(),
  })
  .strict();
export type CreateImageJobRequest = z.infer<typeof createImageJobRequestSchema>;

// --- API Response schemas ---

export const jobResponseSchema = z.object({
  job: backgroundJobSchema,
});
export type JobResponse = z.infer<typeof jobResponseSchema>;

export const jobListResponseSchema = z.object({
  jobs: z.array(backgroundJobSchema),
});
export type JobListResponse = z.infer<typeof jobListResponseSchema>;
