import type { BackgroundJobType } from "@loomic/shared";

import type { ServerEnv } from "../../config/env.js";
import type { LocalClient } from "../../database/admin.js";
import type { FileQueue } from "../../queue/file-queue.js";
import type { JobService } from "./job-service.js";

export type ExecutorContext = {
  jobService: JobService;
  queueClient: FileQueue;
  getAdminClient: () => LocalClient;
  env: ServerEnv;
  /** Local queue name for the current job (set per-message by the worker). */
  queue: string;
  /** Local queue message id for the current job (set per-message by the worker). */
  msgId: number;
  /**
   * Best-effort VT renewal — extends visibility timeout so the message
   * stays invisible while the executor is still working.
   * Never throws; logs on failure.
   */
  renewVt: (vtSeconds: number) => Promise<void>;
};

export type JobExecutor = (
  jobId: string,
  payload: Record<string, unknown>,
  ctx: ExecutorContext,
) => Promise<Record<string, unknown>>;

const executors = new Map<BackgroundJobType, JobExecutor>();

export function registerExecutor(
  jobType: BackgroundJobType,
  executor: JobExecutor,
): void {
  executors.set(jobType, executor);
}

export function getExecutor(
  jobType: BackgroundJobType,
): JobExecutor | undefined {
  return executors.get(jobType);
}
