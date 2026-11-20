import { pathToFileURL } from "node:url";
import { registerProviderAddonExecutors } from "./addons/registry.js";
import { closeSqlite } from "./database/sqlite-connection.js";
import { MediaPersistenceService } from "./features/uploads/media-persistence-service.js";

import { bootstrap } from "global-agent";

// Enable HTTP proxy for all outbound requests if GLOBAL_AGENT_HTTP_PROXY is set
bootstrap();

// Native fetch() proxy — needed for @google/generative-ai SDK
if (process.env.GLOBAL_AGENT_HTTP_PROXY) {
  const { ProxyAgent, setGlobalDispatcher } = await import("undici");
  setGlobalDispatcher(new ProxyAgent(process.env.GLOBAL_AGENT_HTTP_PROXY));
}

import { randomUUID } from "node:crypto";
import { loadServerEnv } from "./config/env.js";
import { createRuntimeProviderConfigStore } from "./config/runtime-provider-config.js";
import { readMp4Metadata } from "./features/jobs/executors/async-video.js";
import {
  type ExecutorContext,
  getExecutor,
  getExecutorRegistrations,
  getJobPolicy,
} from "./features/jobs/job-executor.js";
import { createJobService } from "./features/jobs/job-service.js";
import { createLocalClient } from "./local-client.js";
import { createLocalClientFactory } from "./local-client.js";
import { type FileQueueMessage, createFileQueue } from "./queue/file-queue.js";
import { readLocalAsset, writeLocalAsset } from "./storage/local-assets.js";
import { structuredLogger } from "./utils/structured-logger.js";

// Import executors to trigger registration via side effects
import "./features/jobs/executors/image-generation.js";
import "./features/jobs/executors/video-generation.js";

import type { BackgroundJobType } from "@loomic/shared";

// Register all image/video providers via shared helper (keeps parity with app.ts)
import { registerAllProviders } from "./generation/providers/register-all.js";
import { clearProviders } from "./generation/providers/registry.js";

registerProviderAddonExecutors();

// 代码执行由 LocalShellBackend 的内置 execute 工具直接处理，不走 local queue。
const registrations = getExecutorRegistrations();
const QUEUES = [...new Set(registrations.map(({ policy }) => policy.queue))];
const QUEUE_TO_TYPE = Object.fromEntries(
  registrations.map(({ jobType, policy }) => [policy.queue, jobType]),
) as Record<string, BackgroundJobType>;
const VT_BY_QUEUE = Object.fromEntries(
  registrations.map(({ policy }) => [
    policy.queue,
    policy.visibilityTimeoutSeconds ?? 120,
  ]),
);

async function main() {
  const initialEnv = loadServerEnv();
  const providerSettingsStore = createRuntimeProviderConfigStore(
    initialEnv.dataRoot,
  );
  await providerSettingsStore.initialize(initialEnv.providerConnections);
  const env = loadServerEnv({
    // The master switch blocks new submissions; accepted jobs still finish.
    providerConnections: providerSettingsStore.getActiveConnections(true),
  });

  // Register all generation providers (shared with app.ts)
  registerAllProviders(env);

  const queueClient = createFileQueue(env.dataRoot);
  const createUserClient = createLocalClientFactory(env);

  let adminClient: ReturnType<typeof createLocalClient> | undefined;
  const getAdminClient = () => {
    adminClient ??= createLocalClient(env);
    return adminClient;
  };

  await new MediaPersistenceService(
    `http://localhost:${env.port}`,
  ).synchronizeAll(getAdminClient().database);

  const jobService = createJobService({
    createUserClient,
    getAdminClient,
  });
  const workerId = env.workerId ?? randomUUID().slice(0, 8);
  const tag = `[worker:${workerId}]`;
  structuredLogger.info("worker_auto_cleanup_disabled", {
    tag,
    reason:
      "User-driven cleanup: archive a project or explicitly run admin maintenance.",
  });

  // Base context — per-message fields (queue, msgId, renewVt) are added in processMessage
  const baseCtx = {
    jobService,
    queueClient,
    getAdminClient,
    env,
    assetStorage: {
      read: (bucket: string, objectPath: string) =>
        readLocalAsset(env.localStorageRoot, bucket, objectPath),
      write: (
        bucket: string,
        objectPath: string,
        buffer: Buffer,
        upsert?: boolean,
      ) =>
        writeLocalAsset(
          env.localStorageRoot,
          bucket,
          objectPath,
          buffer,
          upsert,
        ),
    },
    readMp4Metadata,
  };

  const CONCURRENCY_BY_QUEUE: Record<string, number> = {
    image_generation_jobs: env.workerImageConcurrency ?? 3,
    video_generation_jobs: env.workerVideoConcurrency ?? 2,
  };

  const inFlightByQueue = new Map<string, Set<Promise<void>>>(
    QUEUES.map((q) => [q, new Set()]),
  );

  // Poll durable messages while respecting each queue’s visibility lease.
  const pollTimeoutSeconds = Math.max(
    1,
    Math.floor((env.workerPollIntervalMs ?? 5000) / 1000),
  );
  let running = true;

  // Graceful shutdown — wait for in-flight jobs then exit
  const shutdown = async () => {
    if (!running) return;
    running = false;
    const totalInFlight = [...inFlightByQueue.values()].reduce(
      (n, s) => n + s.size,
      0,
    );
    structuredLogger.info("worker_shutdown_started", {
      tag,
      inFlight: totalInFlight,
    });
    const allTasks = [...inFlightByQueue.values()].flatMap((s) => [...s]);
    if (allTasks.length > 0) {
      await Promise.allSettled(allTasks);
    }
    await queueClient.shutdown();
    closeSqlite(env.dataRoot);
    structuredLogger.info("worker_shutdown_complete", { tag });
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  const concurrencyDesc = QUEUES.map(
    (q) => `${q}=${CONCURRENCY_BY_QUEUE[q] ?? 1}`,
  ).join(", ");
  structuredLogger.info("worker_started", {
    tag,
    concurrency: concurrencyDesc,
    longPollTimeoutSeconds: pollTimeoutSeconds,
  });

  while (running) {
    for (const queue of QUEUES) {
      try {
        const inFlight = inFlightByQueue.get(queue);
        if (!inFlight) continue;
        const cap = CONCURRENCY_BY_QUEUE[queue] ?? 1;
        const available = cap - inFlight.size;
        if (available <= 0) continue;

        const vt = VT_BY_QUEUE[queue] ?? 120;
        const messages = await queueClient.readWithPoll(
          queue,
          vt,
          available,
          pollTimeoutSeconds,
          500,
        );

        if (messages.length > 0) {
          try {
            await providerSettingsStore.reload();
            env.providerConnections =
              providerSettingsStore.getActiveConnections(true);
            clearProviders();
            registerAllProviders(env);
          } catch (error) {
            structuredLogger.error("worker_provider_settings_reload_failed", {
              tag,
              error,
            });
          }
        }

        for (const msg of messages) {
          const ctx: ExecutorContext = {
            ...baseCtx,
            queue,
            msgId: msg.msg_id,
            renewVt: async (vtSeconds: number) => {
              try {
                await queueClient.setVt(queue, msg.msg_id, vtSeconds);
              } catch (e) {
                structuredLogger.warn(
                  "worker_visibility_timeout_renew_failed",
                  {
                    tag,
                    msgId: msg.msg_id,
                    error: e,
                  },
                );
              }
            },
          };
          const task = processMessage(queue, msg, ctx, tag)
            .catch((error) =>
              structuredLogger.error("worker_job_processing_failed", {
                tag,
                jobId: msg.message.job_id,
                error,
              }),
            )
            .finally(() => inFlight.delete(task));
          inFlight.add(task);
        }
      } catch (err) {
        structuredLogger.error("worker_queue_poll_failed", {
          tag,
          queue,
          error: err,
        });
      }
    }
  }
}

export async function processMessage(
  queue: string,
  msg: FileQueueMessage,
  ctx: ExecutorContext,
  tag: string,
) {
  const jobId = msg.message.job_id as string;
  const jobType =
    (msg.message.job_type as BackgroundJobType) ?? QUEUE_TO_TYPE[queue];

  if (!jobId || !jobType) {
    structuredLogger.error("worker_invalid_message", {
      tag,
      queue,
      message: msg.message,
    });
    await ctx.queueClient.archive(queue, msg.msg_id);
    return;
  }

  const job = await ctx.jobService.getJobAdmin(jobId);
  const policy = getJobPolicy(jobType);
  if (
    ["canceled", "succeeded", "dead_letter"].includes(job.status) ||
    (policy?.failureMode === "fail" && job.status === "failed")
  ) {
    await ctx.queueClient.archive(queue, msg.msg_id);
    return;
  }

  // Extract traceability context from local queue message (if present)
  const sessionShort =
    typeof msg.message.session_id === "string"
      ? msg.message.session_id.slice(0, 8)
      : undefined;
  const startTime = Date.now();
  structuredLogger.info("worker_job_processing", {
    tag,
    jobId,
    jobType,
    sessionId: sessionShort,
  });

  const executor = getExecutor(jobType);
  if (!executor || !policy) {
    structuredLogger.error("worker_executor_missing", { tag, jobId, jobType });
    await ctx.jobService.markFailed(
      jobId,
      "no_executor",
      `No executor registered for ${jobType}`,
    );
    await ctx.queueClient.archive(queue, msg.msg_id);
    return;
  }

  // Increment attempt count
  const attempts = policy.incrementAttempt
    ? await ctx.jobService.incrementAttempt(jobId)
    : undefined;
  const heartbeatSeconds = policy.heartbeatSeconds;
  const heartbeat = heartbeatSeconds
    ? setInterval(
        () =>
          void ctx.renewVt(
            policy.visibilityTimeoutSeconds ??
              Math.max(heartbeatSeconds * 4, 120),
          ),
        heartbeatSeconds * 1000,
      )
    : undefined;

  let jobCompleted = false;
  try {
    // Mark running
    await ctx.jobService.markRunning(jobId);
    const result = await executor(
      jobId,
      msg.message as Record<string, unknown>,
      ctx,
    );
    await ctx.jobService.markSucceeded(jobId, result);
    await ctx.queueClient.deleteMsg(queue, msg.msg_id);
    jobCompleted = true;
    structuredLogger.info("worker_job_succeeded", {
      tag,
      jobId,
      elapsedMs: Date.now() - startTime,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    const errorCode = (err as { code?: string })?.code ?? "executor_error";

    if (policy.retrySignal?.code === errorCode) {
      jobCompleted = true;
      await ctx.renewVt(
        (err as { delay?: number }).delay ??
          policy.retrySignal.defaultDelaySeconds,
      );
      return;
    }
    if (policy.failureMode === "fail") {
      await ctx.jobService.markFailed(jobId, errorCode, errorMessage);
      await ctx.queueClient.archive(queue, msg.msg_id);
      jobCompleted = true;
      structuredLogger.error("worker_image_job_failed", {
        tag,
        jobId,
        errorCode,
        durationMs: Date.now() - startTime,
        error: errorMessage,
      });
      return;
    }

    // Non-retryable errors: retrying with the same input will always fail.
    // Dead-letter immediately so the caller (agent polling) gets fast feedback.
    const NON_RETRYABLE_CODES = new Set([
      "invalid_input",
      "model_not_found",
      "provider_not_found",
      "safety_filter",
      "provider_submit_failed",
      "provider_recovery_unavailable",
      "provider_generation_failed",
      "provider_result_missing",
    ]);
    const { attempt_count, max_attempts } =
      attempts ?? (await ctx.jobService.incrementAttempt(jobId));
    const shouldDeadLetter =
      attempt_count >= max_attempts || NON_RETRYABLE_CODES.has(errorCode);

    if (shouldDeadLetter) {
      await ctx.jobService.markDeadLetter(jobId, errorCode, errorMessage);
      await ctx.queueClient.archive(queue, msg.msg_id);
      jobCompleted = true;

      structuredLogger.error("worker_job_dead_lettered", {
        tag,
        jobId,
        attempts: attempt_count,
        durationMs: Date.now() - startTime,
        error: errorMessage,
      });
    } else {
      await ctx.jobService.markFailed(jobId, errorCode, errorMessage);
      jobCompleted = true;
      // Message will re-appear after VT expires for retry
      structuredLogger.warn("worker_job_retryable_failure", {
        tag,
        jobId,
        attempt: attempt_count,
        maxAttempts: max_attempts,
        durationMs: Date.now() - startTime,
        error: errorMessage,
      });
    }
  } finally {
    clearInterval(heartbeat);
    // shortcut: This status check does not protect against concurrent updates.
    if (!jobCompleted) {
      try {
        const current = await ctx.jobService.getJobAdmin(jobId);
        if (current.status === "running") {
          await ctx.jobService.markFailed(
            jobId,
            "worker_crash",
            "Job was left in running state due to worker failure",
          );
          structuredLogger.error("worker_job_orphaned_running_state", {
            tag,
            jobId,
            durationMs: Date.now() - startTime,
          });
        }
      } catch (cleanupErr) {
        structuredLogger.error("worker_job_cleanup_failed", {
          tag,
          jobId,
          error: cleanupErr,
        });
      }
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((err) => {
    structuredLogger.error("worker_fatal_error", { error: err });
    process.exit(1);
  });
}
