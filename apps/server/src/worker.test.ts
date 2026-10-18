import { beforeEach, describe, expect, it, vi } from "vitest";

const getExecutor = vi.hoisted(() => vi.fn());
vi.mock("./features/jobs/job-executor.js", () => ({
  getExecutor,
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

function context(overrides: Partial<ExecutorContext> = {}) {
  const pgmq = {
    archive: vi.fn(async () => true),
    deleteMsg: vi.fn(async () => true),
  };
  const jobService = {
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
      pgmq,
      jobService,
      getAdminClient: () => admin,
    } as unknown as ExecutorContext,
    pgmq,
    jobService,
    admin,
    ...overrides,
  };
}

describe("worker message processing", () => {
  beforeEach(() => getExecutor.mockReset());

  it("archives malformed messages", async () => {
    const { ctx, pgmq } = context();
    await processMessage(
      "image_generation_jobs",
      message({}),
      ctx,
      {} as never,
      "test",
    );
    expect(pgmq.archive).toHaveBeenCalledWith("image_generation_jobs", 7);
  });

  it("marks missing executors as failed and archives the message", async () => {
    getExecutor.mockReturnValueOnce(undefined);
    const { ctx, pgmq, jobService } = context();
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      {} as never,
      "test",
    );
    expect(jobService.markFailed).toHaveBeenCalledWith(
      "job-1",
      "no_executor",
      expect.any(String),
    );
    expect(pgmq.archive).toHaveBeenCalledWith("image_generation_jobs", 7);
  });

  it("runs successful jobs and deletes their queue message", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => ({ asset_id: "asset-1" })),
    );
    const { ctx, pgmq, jobService } = context();
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      {} as never,
      "test",
    );
    expect(jobService.markRunning).toHaveBeenCalledWith("job-1");
    expect(jobService.markSucceeded).toHaveBeenCalledWith("job-1", {
      asset_id: "asset-1",
    });
    expect(pgmq.deleteMsg).toHaveBeenCalledWith("image_generation_jobs", 7);
  });

  it("keeps retryable failures in the queue", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => {
        throw new Error("temporary failure");
      }),
    );
    const { ctx, pgmq, jobService } = context();
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      {} as never,
      "test",
    );
    expect(jobService.markFailed).toHaveBeenCalledWith(
      "job-1",
      "executor_error",
      "temporary failure",
    );
    expect(pgmq.archive).not.toHaveBeenCalled();
  });

  it("dead-letters non-retryable failures and refunds credits", async () => {
    getExecutor.mockReturnValueOnce(
      vi.fn(async () => {
        const error = new Error("bad input") as Error & { code: string };
        error.code = "invalid_input";
        throw error;
      }),
    );
    const { ctx, pgmq, jobService } = context();
    const creditService = { refundCredits: vi.fn(async () => "tx-1") };
    await processMessage(
      "image_generation_jobs",
      message({ job_id: "job-1", job_type: "image_generation" }),
      ctx,
      creditService as never,
      "test",
    );
    expect(jobService.markDeadLetter).toHaveBeenCalledWith(
      "job-1",
      "invalid_input",
      "bad input",
    );
    expect(pgmq.archive).toHaveBeenCalledWith("image_generation_jobs", 7);
    expect(creditService.refundCredits).toHaveBeenCalledWith(
      "workspace-1",
      "user-1",
      4,
      "job-1",
      "Auto-refund: job failed",
    );
  });
});
