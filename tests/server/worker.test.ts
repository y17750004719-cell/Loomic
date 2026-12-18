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
vi.mock("../../apps/server/src/features/jobs/job-executor.js", () => ({
  getExecutor,
  getJobPolicy,
  getExecutorRegistrations,
  registerExecutor: vi.fn(),
}));
vi.mock("../../apps/server/src/utils/structured-logger.js", () => ({
  structuredLogger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

import type { ExecutorContext } from "../../apps/server/src/features/jobs/job-executor.js";
import type { FileQueueMessage } from "../../apps/server/src/queue/file-queue.js";
import { structuredLogger } from "../../apps/server/src/utils/structured-logger.js";
import { processMessage, runWorkerLoop } from "../../apps/server/src/worker.js";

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
    claimJobForExecution: vi.fn(
      async () =>
        ({ attempt_count: 1, max_attempts: 3 }) as {
          attempt_count: number;
          max_attempts: number;
        } | null,
    ),
    settleClaimedJob: vi.fn(async () => true),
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

describe("worker scheduling", () => {
  const images = "image_generation_jobs";
  const videos = "video_generation_jobs";
  const workflow = "workflow_run_jobs";

  it("scans past empty queues and sleeps between idle scans", async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const process = vi.fn(async () => {});
    const read = vi.fn(async (queue: string) =>
      queue === workflow && process.mock.calls.length === 0
        ? [message({})]
        : [],
    );
    const done = runWorkerLoop({
      signal: stop.signal,
      pollIntervalMs: 500,
      concurrency: { [images]: 3, [videos]: 2 },
      read,
      process,
      prepareBatch: async () => {},
      tag: "test",
    });
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(read.mock.calls.slice(0, 3)).toEqual([
        [images, 120, 3],
        [videos, 120, 2],
        [workflow, 120, 1],
      ]);
      expect(process).toHaveBeenCalledTimes(1);
      const idleReads = read.mock.calls.length;
      await vi.advanceTimersByTimeAsync(499);
      expect(read).toHaveBeenCalledTimes(idleReads);
      await vi.advanceTimersByTimeAsync(1);
      expect(read).toHaveBeenCalledTimes(idleReads + 3);
    } finally {
      stop.abort();
      await done;
      vi.useRealTimers();
    }
  });

  it("keeps heartbeats alive at 3/2/1 capacity and drains on stop", async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const release = new Map<string, Array<() => void>>();
    const renewVt = vi.fn(async () => {});
    getExecutor.mockImplementation(
      (jobType: string) => () =>
        new Promise<void>((resolve) => {
          const jobs = release.get(jobType) ?? [];
          jobs.push(resolve);
          release.set(jobType, jobs);
        }),
    );
    const read = vi.fn(async (queue: string, _vt: number, count: number) =>
      Array.from({ length: count }, () =>
        message({ job_id: "job-1", job_type: queue.slice(0, -5) }),
      ),
    );
    const done = runWorkerLoop({
      signal: stop.signal,
      pollIntervalMs: 500,
      concurrency: { [images]: 3, [videos]: 2 },
      read,
      process: (queue, msg) =>
        processMessage(queue, msg, { ...context().ctx, renewVt }, "test"),
      prepareBatch: async () => {},
      tag: "test",
    });
    try {
      await vi.advanceTimersByTimeAsync(30_000);
      expect(read).toHaveBeenCalledTimes(3);
      expect(renewVt).toHaveBeenCalledWith(120);
      release.get("image_generation")?.shift()?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledTimes(4);
      expect(read).toHaveBeenLastCalledWith(images, 120, 1);
      stop.abort();
      const drained = vi.fn();
      void done.then(drained);
      await vi.advanceTimersByTimeAsync(500);
      expect(drained).not.toHaveBeenCalled();
      expect(read).toHaveBeenCalledTimes(4);
    } finally {
      stop.abort();
      for (const jobs of release.values()) for (const finish of jobs) finish();
      await done;
      getExecutor.mockReset();
      vi.useRealTimers();
    }
  });

  it("backs off read errors and leaves in-progress claims unstarted after stop", async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    let completeClaim!: (messages: FileQueueMessage[]) => void;
    const claim = new Promise<FileQueueMessage[]>((resolve) => {
      completeClaim = resolve;
    });
    const read = vi
      .fn(async (): Promise<FileQueueMessage[]> => [])
      .mockRejectedValue(new Error("read failure"));
    const process = vi.fn(async () => {});
    const done = runWorkerLoop({
      signal: stop.signal,
      pollIntervalMs: 500,
      concurrency: { [images]: 3, [videos]: 2 },
      read,
      process,
      prepareBatch: async () => {},
      tag: "test",
    });
    try {
      await vi.advanceTimersByTimeAsync(499);
      expect(read).toHaveBeenCalledTimes(3);
      read.mockImplementationOnce(() => claim);
      await vi.advanceTimersByTimeAsync(1);
      expect(read).toHaveBeenCalledTimes(4);
      stop.abort();
      completeClaim([message({})]);
      await done;
      expect(read).toHaveBeenCalledTimes(4);
      expect(process).not.toHaveBeenCalled();
    } finally {
      stop.abort();
      completeClaim([]);
      await done;
      vi.useRealTimers();
    }
  });
});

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
      expect(queueClient.archive).toHaveBeenCalledWith({
        queue: "image_generation_jobs",
        messageId: 7,
        version: 1,
      });
    },
  );

  it("never runs the executor when cancellation wins the execution claim", async () => {
    const executor = vi.fn();
    getExecutor.mockReturnValue(executor);
    const { ctx, queueClient, jobService } = context();
    jobService.claimJobForExecution.mockResolvedValue(null);
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1" }),
      ctx,
      "test",
    );
    expect(executor).not.toHaveBeenCalled();
    expect(queueClient.archive).toHaveBeenCalledWith({
      queue: "image_generation_jobs",
      messageId: 7,
      version: 1,
    });
  });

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
    expect(queueClient.archive).toHaveBeenCalledWith({
      queue: "image_generation_jobs",
      messageId: 7,
      version: 1,
    });
  });

  it("marks missing executors as failed and archives the message", async () => {
    getExecutor.mockReturnValueOnce(undefined);
    const { ctx, jobService } = context();
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      "test",
    );
    expect(jobService.settleClaimedJob).toHaveBeenCalledWith(
      expect.objectContaining({ version: 1 }),
      "job-1",
      {
        status: "failed",
        errorCode: "no_executor",
        errorMessage: expect.any(String),
      },
      true,
    );
  });

  it("runs successful jobs and deletes their queue message", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => ({ asset_id: "asset-1" })),
    );
    const { ctx, jobService } = context();
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      "test",
    );
    expect(jobService.claimJobForExecution).toHaveBeenCalledWith(
      expect.objectContaining({ version: 1 }),
      "job-1",
      true,
    );
    expect(jobService.settleClaimedJob).toHaveBeenCalledWith(
      { queue: "image_generation_jobs", messageId: 7, version: 1 },
      "job-1",
      { status: "succeeded", result: { asset_id: "asset-1" } },
      true,
    );
  });

  it("keeps retryable video failures in the queue", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => {
        throw new Error("temporary failure");
      }),
    );
    const { ctx, jobService } = context();
    await processMessage(
      "video_generation_jobs",
      message({ job_id: "job-1", job_type: "video_generation" }),
      ctx,
      "test",
    );
    expect(jobService.settleClaimedJob).toHaveBeenCalledWith(
      expect.objectContaining({ version: 1 }),
      "job-1",
      {
        status: "failed",
        errorCode: "executor_error",
        errorMessage: "temporary failure",
      },
      false,
    );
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
    jobService.claimJobForExecution.mockImplementation(async () => {
      status = "running";
      return { attempt_count: 1, max_attempts: 3 };
    });
    jobService.settleClaimedJob
      .mockRejectedValueOnce(new Error("database write failed"))
      .mockImplementationOnce(async () => {
        status = "failed";
        return true;
      });

    await expect(
      processMessage(
        "image_generation_jobs",
        message({ job_id: "job-1", job_type: "image_generation" }),
        ctx,
        "test",
      ),
    ).rejects.toThrow("database write failed");

    expect(jobService.settleClaimedJob).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ version: 1 }),
      "job-1",
      {
        status: "failed",
        errorCode: "worker_crash",
        errorMessage: "Job was left in running state due to worker failure",
      },
      false,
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
    const { ctx, jobService } = context();
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      "test",
    );
    expect(jobService.settleClaimedJob).toHaveBeenCalledWith(
      expect.objectContaining({ version: 1 }),
      "job-1",
      {
        status: "failed",
        errorCode: "provider_generation_failed",
        errorMessage: "provider failed",
      },
      true,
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
    const { ctx, jobService } = context();
    await processMessage(
      "video_generation_jobs",
      message({ job_id: "job-1", job_type: "video_generation" }),
      ctx,
      "test",
    );
    expect(jobService.settleClaimedJob).toHaveBeenCalledWith(
      { queue: "video_generation_jobs", messageId: 7, version: 1 },
      "job-1",
      {
        status: "dead_letter",
        errorCode: "invalid_input",
        errorMessage: "bad input",
      },
      true,
    );
  });
});
