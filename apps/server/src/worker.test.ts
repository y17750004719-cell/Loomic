import { beforeEach, describe, expect, it, vi } from "vitest";

const getExecutor = vi.hoisted(() => vi.fn());
const getJobPolicy = vi.hoisted(() =>
  vi.fn((jobType: string) => {
    const policies: Record<string, unknown> = {
      image_generation: {
        queue: "image_generation_jobs",
        incrementAttempt: true,
        cancel: "immediate",
        failureMode: "fail",
      },
      video_generation: {
        queue: "video_generation_jobs",
        incrementAttempt: true,
        cancel: "immediate",
        failureMode: "retry",
      },
      workflow_run: {
        queue: "workflow_run_jobs",
        incrementAttempt: false,
        heartbeatSeconds: 30,
        visibilityTimeoutSeconds: 120,
        retrySignal: { code: "workflow_pending", defaultDelaySeconds: 5 },
        cancel: "remote-ack",
        failureMode: "retry",
      },
    };
    return policies[jobType];
  }),
);
const getExecutorRegistrations = vi.hoisted(() => () => [
  { jobType: "image_generation", policy: { queue: "image_generation_jobs" } },
  { jobType: "video_generation", policy: { queue: "video_generation_jobs" } },
  { jobType: "workflow_run", policy: { queue: "workflow_run_jobs" } },
]);
vi.mock("./features/jobs/job-executor.js", () => ({
  getExecutor,
  getJobPolicy,
  getExecutorRegistrations,
  registerExecutor: vi.fn(),
}));
vi.mock("./utils/structured-logger.js", () => ({
  structuredLogger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

import type { ExecutorContext } from "./features/jobs/job-executor.js";
import { structuredLogger } from "./utils/structured-logger.js";
import { processMessage } from "./worker.js";

function message(message: Record<string, unknown>) {
  return {
    msg_id: 7,
    read_ct: 1,
    enqueued_at: "2026-10-18T00:00:00.000Z",
    vt: "2026-10-18T00:00:00.000Z",
    message,
  } as never;
}

function context() {
  const queueClient = {
    archive: vi.fn(async () => true),
    deleteMsg: vi.fn(async () => true),
  };
  const jobService = {
    getJobAdmin: vi.fn(async () => ({ status: "queued" })),
    incrementAttempt: vi.fn(async () => ({
      attempt_count: 1,
      max_attempts: 3,
    })),
    markRunning: vi.fn(async () => undefined),
    markSucceeded: vi.fn(async () => undefined),
    markFailed: vi.fn(async () => undefined),
    markDeadLetter: vi.fn(async () => undefined),
  };
  const admin = {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn(async () => ({
            data: {
              credits_cost: 4,
              workspace_id: "workspace-1",
              created_by: "user-1",
            },
            error: null,
          })),
        })),
      })),
    })),
  };
  return {
    ctx: {
      queueClient,
      jobService,
      getAdminClient: () => admin,
    } as unknown as ExecutorContext,
    queueClient,
    jobService,
    admin,
  };
}

describe("worker message processing", () => {
  beforeEach(() => getExecutor.mockReset());

  it.each(["canceled", "succeeded", "dead_letter", "failed"])(
    "does not execute a %s job",
    async (status) => {
      const { ctx, jobService, queueClient } = context();
      jobService.getJobAdmin.mockResolvedValue({ status });
      await processMessage(
        "image_generation_jobs",
        message({ job_id: "job-1", job_type: "image_generation" }),
        ctx,
        "test",
      );
      expect(jobService.incrementAttempt).not.toHaveBeenCalled();
      expect(queueClient.archive).toHaveBeenCalledWith(
        "image_generation_jobs",
        7,
      );
    },
  );

  it("polls a workflow without spending a retry or archiving its queue message", async () => {
    const { ctx, jobService, queueClient } = context();
    ctx.renewVt = vi.fn(async () => {});
    getExecutor.mockReturnValue(
      vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error(), { code: "workflow_pending", delay: 35 }),
        ),
    );
    await processMessage(
      "workflow_run_jobs",
      message({ job_id: "job-1", job_type: "workflow_run" }),
      ctx,
      "test",
    );
    expect(ctx.renewVt).toHaveBeenCalledWith(35);
    expect(jobService.incrementAttempt).not.toHaveBeenCalled();
    expect(queueClient.archive).not.toHaveBeenCalled();
  });

  it("archives malformed messages", async () => {
    const { ctx, queueClient } = context();
    await processMessage("image_generation_jobs", message({}), ctx, "test");
    expect(queueClient.archive).toHaveBeenCalledWith(
      "image_generation_jobs",
      7,
    );
  });

  it("marks missing executors as failed and archives the message", async () => {
    getExecutor.mockReturnValueOnce(undefined);
    const { ctx, queueClient, jobService } = context();
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      "test",
    );
    expect(jobService.markFailed).toHaveBeenCalledWith(
      "job-1",
      "no_executor",
      expect.any(String),
    );
    expect(queueClient.archive).toHaveBeenCalledWith(
      "image_generation_jobs",
      7,
    );
  });

  it("runs successful jobs and deletes their queue message", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => ({ asset_id: "asset-1" })),
    );
    const { ctx, queueClient, jobService } = context();
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      "test",
    );
    expect(jobService.markRunning).toHaveBeenCalledWith("job-1");
    expect(jobService.markSucceeded).toHaveBeenCalledWith("job-1", {
      asset_id: "asset-1",
    });
    expect(queueClient.deleteMsg).toHaveBeenCalledWith(
      "image_generation_jobs",
      7,
    );
  });

  it("keeps retryable video failures in the queue", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => {
        throw new Error("temporary failure");
      }),
    );
    const { ctx, queueClient, jobService } = context();
    await processMessage(
      "video_generation_jobs",
      message({ job_id: "job-1", job_type: "video_generation" }),
      ctx,
      "test",
    );
    expect(jobService.markFailed).toHaveBeenCalledWith(
      "job-1",
      "executor_error",
      "temporary failure",
    );
    expect(queueClient.archive).not.toHaveBeenCalled();
  });

  it("repairs a running job when marking a failure fails", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => {
        throw new Error("temporary failure");
      }),
    );
    const { ctx, jobService } = context();
    let status = "queued";
    jobService.getJobAdmin.mockImplementation(async () => ({ status }));
    jobService.markRunning.mockImplementation(async () => {
      status = "running";
    });
    jobService.markFailed
      .mockRejectedValueOnce(new Error("database write failed"))
      .mockImplementationOnce(async () => {
        status = "failed";
      });

    await expect(
      processMessage(
        "image_generation_jobs",
        message({ job_id: "job-1", job_type: "image_generation" }),
        ctx,
        "test",
      ),
    ).rejects.toThrow("database write failed");

    expect(jobService.markFailed).toHaveBeenNthCalledWith(
      2,
      "job-1",
      "worker_crash",
      "Job was left in running state due to worker failure",
    );
    expect(status).toBe("failed");
    expect(structuredLogger.error).toHaveBeenCalledWith(
      "worker_job_orphaned_running_state",
      expect.objectContaining({ tag: "test", jobId: "job-1" }),
    );
  });

  it("marks image failures terminal and archives without retry", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => {
        const error = new Error("provider failed") as Error & { code: string };
        error.code = "provider_generation_failed";
        throw error;
      }),
    );
    const { ctx, queueClient, jobService } = context();
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      "test",
    );
    expect(jobService.markFailed).toHaveBeenCalledWith(
      "job-1",
      "provider_generation_failed",
      "provider failed",
    );
    expect(jobService.markDeadLetter).not.toHaveBeenCalled();
    expect(queueClient.archive).toHaveBeenCalledWith(
      "image_generation_jobs",
      7,
    );
  });

  it("dead-letters non-retryable video failures", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => {
        const error = new Error("bad input") as Error & { code: string };
        error.code = "invalid_input";
        throw error;
      }),
    );
    const { ctx, queueClient, jobService } = context();
    await processMessage(
      "video_generation_jobs",
      message({ job_id: "job-1", job_type: "video_generation" }),
      ctx,
      "test",
    );
    expect(jobService.markDeadLetter).toHaveBeenCalledWith(
      "job-1",
      "invalid_input",
      "bad input",
    );
    expect(queueClient.archive).toHaveBeenCalledWith(
      "video_generation_jobs",
      7,
    );
  });
});
