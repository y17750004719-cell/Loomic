import type {
  BackgroundJob,
  BackgroundJobStatus,
  BackgroundJobType,
  Json,
} from "@loomic/shared";
import { structuredLogger } from "../../utils/structured-logger.js";
import { getExecutorRegistration } from "./job-executor.js";

import type { AuthenticatedUser, LocalClient } from "../../database/user.js";

export class JobServiceError extends Error {
  readonly statusCode: number;
  readonly code:
    | "no_visible_layers"
    | "job_not_found"
    | "job_create_failed"
    | "job_query_failed"
    | "job_cancel_failed";

  constructor(
    code: JobServiceError["code"],
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.name = "JobServiceError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type CreateJobInput = {
  idempotencyKey?: string;
  strictIdempotency?: boolean;
  workspaceId: string;
  projectId?: string;
  canvasId?: string;
  sessionId?: string;
  threadId?: string;
  jobType: BackgroundJobType;
  payload: Record<string, unknown>;
};

export type JobService = {
  createJob(
    user: AuthenticatedUser,
    input: CreateJobInput,
  ): Promise<BackgroundJob>;
  getJob(user: AuthenticatedUser, jobId: string): Promise<BackgroundJob>;
  listJobs(
    user: AuthenticatedUser,
    filters?: { status?: BackgroundJobStatus; jobType?: BackgroundJobType },
  ): Promise<BackgroundJob[]>;
  cancelJob(user: AuthenticatedUser, jobId: string): Promise<BackgroundJob>;
  getJobAdmin(jobId: string): Promise<BackgroundJob>;

  // Admin-only methods (use admin client, no user auth)
  markRunning(jobId: string): Promise<void>;
  markSucceeded(jobId: string, result: Record<string, unknown>): Promise<void>;
  markFailed(
    jobId: string,
    errorCode: string,
    errorMessage: string,
  ): Promise<void>;
  markDeadLetter(
    jobId: string,
    errorCode: string,
    errorMessage: string,
  ): Promise<void>;
  incrementAttempt(
    jobId: string,
  ): Promise<{ attempt_count: number; max_attempts: number }>;
};

export function createJobService(options: {
  createUserClient: (accessToken: string) => LocalClient;
  getAdminClient: () => LocalClient;
}): JobService {
  function mapJobRow(row: Record<string, unknown>): BackgroundJob {
    return {
      id: row.id as string,
      workspace_id: row.workspace_id as string,
      project_id: (row.project_id as string) ?? null,
      canvas_id: (row.canvas_id as string) ?? null,
      session_id: (row.session_id as string) ?? null,
      thread_id: (row.thread_id as string) ?? null,
      queue_name: row.queue_name as string,
      job_type: row.job_type as BackgroundJob["job_type"],
      status: row.status as BackgroundJob["status"],
      payload: (row.payload as Record<string, unknown>) ?? {},
      result: (row.result as Record<string, unknown>) ?? null,
      error_code: (row.error_code as string) ?? null,
      error_message: (row.error_message as string) ?? null,
      attempt_count: row.attempt_count as number,
      max_attempts: row.max_attempts as number,
      created_by: row.created_by as string,
      created_at: row.created_at as string,
      updated_at: row.updated_at as string,
      started_at: (row.started_at as string) ?? null,
      completed_at: (row.completed_at as string) ?? null,
      failed_at: (row.failed_at as string) ?? null,
      canceled_at: (row.canceled_at as string) ?? null,
      vendor_prediction_id: (row.vendor_prediction_id as string) ?? null,
      vendor_name: (row.vendor_name as string) ?? null,
      generation_completed_at: (row.generation_completed_at as string) ?? null,
      download_completed_at: (row.download_completed_at as string) ?? null,
    };
  }

  const SELECT_COLS =
    "id, workspace_id, project_id, canvas_id, session_id, thread_id, queue_name, job_type, status, payload, result, error_code, error_message, attempt_count, max_attempts, created_by, created_at, updated_at, started_at, completed_at, failed_at, canceled_at, vendor_prediction_id, vendor_name, generation_completed_at, download_completed_at";

  return {
    async createJob(user, input) {
      const client = options.createUserClient(user.accessToken);
      const queueName = getExecutorRegistration(input.jobType)?.policy.queue;
      if (!queueName)
        throw new JobServiceError(
          "job_create_failed",
          "No queue is registered for this job type.",
          500,
        );

      const { data, error } = await client.operation("create_job_and_enqueue", {
        ...(input.idempotencyKey
          ? { p_idempotency_key: input.idempotencyKey }
          : {}),
        ...(input.strictIdempotency ? { p_strict_idempotency: true } : {}),
        p_workspace_id: input.workspaceId,
        p_project_id: input.projectId ?? null,
        p_canvas_id: input.canvasId ?? null,
        p_session_id: input.sessionId ?? null,
        p_thread_id: input.threadId ?? null,
        p_queue_name: queueName,
        p_job_type: input.jobType,
        p_payload: input.payload as Json,
        p_created_by: user.id,
      });

      const job = Array.isArray(data) ? data[0] : data;
      if (error?.code === "23505")
        throw new JobServiceError(
          "job_create_failed",
          "运行请求与已有请求冲突。",
          409,
        );
      if (error || !job) {
        const errorMessage =
          error && typeof error === "object" && "message" in error
            ? String(error.message)
            : "RPC returned no job row";
        structuredLogger.error("job_create_failed", {
          jobType: input.jobType,
          canvasId: input.canvasId,
          code:
            error && typeof error === "object" && "code" in error
              ? error.code
              : undefined,
          message: errorMessage,
        });
        if (
          /File type mismatch:|File type validation failed for|File is not a valid SVG|Could not detect file type|Invalid inline image encoding|MIME type .* is not allowed/.test(
            errorMessage,
          )
        ) {
          throw new JobServiceError(
            "job_create_failed",
            "上传文件类型校验失败，请重新上传正确格式的文件。",
            400,
          );
        }
        throw new JobServiceError(
          "job_create_failed",
          "Failed to create job record.",
          500,
        );
      }

      return mapJobRow(job as unknown as Record<string, unknown>);
    },

    async getJob(user, jobId) {
      const client = options.createUserClient(user.accessToken);
      const { data: job, error } = await client
        .from("background_jobs")
        .select(SELECT_COLS)
        .eq("id", jobId)
        .maybeSingle();

      if (error) {
        throw new JobServiceError(
          "job_query_failed",
          "Failed to query job.",
          500,
        );
      }
      if (!job) {
        throw new JobServiceError("job_not_found", "Job not found.", 404);
      }
      return mapJobRow(job as unknown as Record<string, unknown>);
    },

    async listJobs(user, filters) {
      const client = options.createUserClient(user.accessToken);
      let query = client
        .from("background_jobs")
        .select(SELECT_COLS)
        .eq("created_by", user.id)
        .order("created_at", { ascending: false })
        .limit(50);

      if (filters?.status) query = query.eq("status", filters.status);
      if (filters?.jobType) query = query.eq("job_type", filters.jobType);

      const { data: jobs, error } = await query;
      if (error) {
        throw new JobServiceError(
          "job_query_failed",
          "Failed to list jobs.",
          500,
        );
      }
      return (jobs ?? []).map((row) =>
        mapJobRow(row as unknown as Record<string, unknown>),
      );
    },

    async cancelJob(user, jobId) {
      const client = options.createUserClient(user.accessToken);
      const database = client.database;
      const existingJob = await client
        .from("background_jobs")
        .select(SELECT_COLS)
        .eq("id", jobId)
        .eq("created_by", user.id)
        .maybeSingle();
      if (existingJob.error || !existingJob.data)
        throw new JobServiceError("job_not_found", "Job not found.", 404);
      const policy = getExecutorRegistration(
        existingJob.data.job_type as BackgroundJobType,
      )?.policy;
      const remoteAck =
        policy?.cancel === "remote-ack" &&
        database &&
        (await database.withWriteLock(() =>
          database.sqlite
            .transaction(() => {
              const row = database.sqlite
                .prepare(
                  "SELECT data FROM background_jobs WHERE id=? AND json_extract(data,'$.created_by')=? AND job_type=?",
                )
                .get(jobId, user.id, existingJob.data?.job_type) as
                | { data: string }
                | undefined;
              if (!row) return;
              const rowJob = JSON.parse(row.data);
              if (!["queued", "running", "failed"].includes(rowJob.status))
                throw new JobServiceError(
                  "job_cancel_failed",
                  "任务已经结束。",
                  409,
                );
              const fields = rowJob.generation_started_at
                ? {
                    cancel_requested: true,
                    error_message: "已请求取消，远端状态待确认。",
                  }
                : { status: "canceled", canceled_at: new Date().toISOString() };
              database.sqlite
                .prepare(
                  "UPDATE background_jobs SET data=json_patch(data,?) WHERE id=?",
                )
                .run(JSON.stringify(fields), jobId);
              return mapJobRow({ ...rowJob, ...fields });
            })
            .immediate(),
        ));
      if (remoteAck) return remoteAck;
      const { data: canceledJob, error } = await client
        .from("background_jobs")
        .update({ status: "canceled", canceled_at: new Date().toISOString() })
        .eq("id", jobId)
        .in(
          "status",
          policy?.failureMode === "retry"
            ? ["queued", "running", "failed"]
            : ["queued", "running"],
        )
        .select(SELECT_COLS)
        .maybeSingle();

      if (error) {
        throw new JobServiceError(
          "job_cancel_failed",
          "Failed to cancel job.",
          500,
        );
      }
      if (!canceledJob) {
        throw new JobServiceError(
          "job_not_found",
          "Job not found or already completed.",
          404,
        );
      }
      return mapJobRow(canceledJob as unknown as Record<string, unknown>);
    },

    async getJobAdmin(jobId) {
      const admin = options.getAdminClient();
      const { data: job, error } = await admin
        .from("background_jobs")
        .select(SELECT_COLS)
        .eq("id", jobId)
        .maybeSingle();

      if (error) {
        throw new JobServiceError(
          "job_query_failed",
          "Failed to query job.",
          500,
        );
      }
      if (!job) {
        throw new JobServiceError("job_not_found", "Job not found.", 404);
      }
      return mapJobRow(job as unknown as Record<string, unknown>);
    },

    // --- Admin-only methods (admin client, bypasses RLS) ---

    async markRunning(jobId) {
      const admin = options.getAdminClient();
      const { error } = await admin
        .from("background_jobs")
        .update({ status: "running", started_at: new Date().toISOString() })
        .eq("id", jobId)
        .in("status", ["queued", "failed", "running"]);
      if (error)
        throw new JobServiceError("job_query_failed", error.message, 500);
    },

    async markSucceeded(jobId, result) {
      const admin = options.getAdminClient();
      const { error } = await admin
        .from("background_jobs")
        .update({
          status: "succeeded",
          result: result as Json,
          completed_at: new Date().toISOString(),
          error_code: null,
          error_message: null,
        })
        .eq("id", jobId)
        .in("status", ["queued", "running", "failed"]);
      if (error)
        throw new JobServiceError("job_query_failed", error.message, 500);
    },

    async markFailed(jobId, errorCode, errorMessage) {
      const admin = options.getAdminClient();
      const { error } = await admin
        .from("background_jobs")
        .update({
          status: "failed",
          error_code: errorCode,
          error_message: errorMessage,
          failed_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .in("status", ["queued", "running", "failed"]);
      if (error)
        throw new JobServiceError("job_query_failed", error.message, 500);
    },

    async markDeadLetter(jobId, errorCode, errorMessage) {
      const admin = options.getAdminClient();
      const { error } = await admin
        .from("background_jobs")
        .update({
          status: "dead_letter",
          error_code: errorCode,
          error_message: errorMessage,
          failed_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .in("status", ["queued", "running", "failed"]);
      if (error)
        throw new JobServiceError("job_query_failed", error.message, 500);
    },

    async incrementAttempt(jobId) {
      const admin = options.getAdminClient();
      const { data, error } = await admin.operation(
        "increment_job_attempt" as never,
        {
          p_job_id: jobId,
        } as never,
      );

      if (error)
        throw new JobServiceError("job_query_failed", error.message, 500);

      const row: unknown = Array.isArray(data) ? data[0] : data;
      if (isAttemptRow(row)) {
        return {
          attempt_count: row.attempt_count,
          max_attempts: row.max_attempts ?? 3,
        };
      }
      throw new JobServiceError("job_not_found", "Job not found.", 404);
    },
  };
}

function isAttemptRow(
  value: unknown,
): value is { attempt_count: number; max_attempts?: number | null } {
  return (
    typeof value === "object" &&
    value !== null &&
    "attempt_count" in value &&
    typeof value.attempt_count === "number" &&
    (!("max_attempts" in value) ||
      value.max_attempts === null ||
      typeof value.max_attempts === "number")
  );
}
