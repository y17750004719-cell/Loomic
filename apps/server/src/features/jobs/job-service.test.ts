import { describe, expect, it, vi } from "vitest";

import { closeSqlite } from "../../database/sqlite-connection.js";
import type { AuthenticatedUser } from "../../database/user.js";
import { structuredLogger } from "../../utils/structured-logger.js";
import { createJobService } from "./job-service.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "user@example.test",
  accessToken: "token",
  userMetadata: {},
};

const job = {
  id: "job-1",
  workspace_id: "workspace-1",
  project_id: null,
  canvas_id: null,
  session_id: null,
  thread_id: null,
  queue_name: "image_generation_jobs",
  job_type: "image_generation",
  status: "queued",
  payload: { prompt: "test" },
  result: null,
  error_code: null,
  error_message: null,
  attempt_count: 0,
  max_attempts: 3,
  created_by: user.id,
  created_at: "2026-10-18T00:00:00.000Z",
  updated_at: "2026-10-18T00:00:00.000Z",
  started_at: null,
  completed_at: null,
  failed_at: null,
  canceled_at: null,
};

function setup(rpcResult: { data: unknown; error: unknown }) {
  const operation = vi.fn().mockResolvedValue(rpcResult);
  const client = { operation };
  const queueClient = { send: vi.fn() };
  const service = createJobService({
    createUserClient: () => client as never,
    getAdminClient: () => ({}) as never,
  });
  return { service, operation, queueClient };
}

describe("job service atomic creation", () => {
  it("surfaces failed durable attempt updates instead of returning fabricated counts", async () => {
    const service = createJobService({
      createUserClient: () => ({}) as never,
      getAdminClient: () =>
        ({
          operation: vi.fn(async () => ({
            data: null,
            error: { message: "disk unavailable" },
          })),
        }) as never,
    });
    await expect(service.incrementAttempt("job-1")).rejects.toMatchObject({
      code: "job_query_failed",
    });
  });

  it("starts retries and preserves cancellation when a late result arrives", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { LOCAL_USER_ID, LOCAL_WORKSPACE_ID } = await import(
      "@loomic/shared"
    );
    const { loadServerEnv } = await import("../../config/env.js");
    const { createLocalClient } = await import("../../local-client.js");
    const root = await mkdtemp(join(tmpdir(), "loomic-job-state-"));
    try {
      const client = createLocalClient(loadServerEnv({ dataRoot: root }, {}));
      await client.operation("bootstrap_local_viewer");
      const service = createJobService({
        createUserClient: () => client,
        getAdminClient: () => client,
      });
      const localUser = { ...user, id: LOCAL_USER_ID };
      const created = await service.createJob(localUser, {
        workspaceId: LOCAL_WORKSPACE_ID,
        jobType: "image_generation",
        payload: {},
      });
      await service.markFailed(created.id, "retry", "temporary failure");
      await service.markRunning(created.id);
      expect((await service.getJobAdmin(created.id)).status).toBe("running");
      await service.markSucceeded(created.id, { image: true });
      expect(await service.getJobAdmin(created.id)).toMatchObject({
        status: "succeeded",
        error_code: null,
        error_message: null,
      });

      const canceled = await service.createJob(localUser, {
        workspaceId: LOCAL_WORKSPACE_ID,
        jobType: "video_generation",
        payload: {},
      });
      await service.markRunning(canceled.id);
      await service.markFailed(canceled.id, "retry", "temporary failure");
      await expect(
        service.cancelJob(localUser, canceled.id),
      ).resolves.toMatchObject({
        status: "canceled",
      });
      await service.markRunning(canceled.id);
      await service.markSucceeded(canceled.id, { ignored: true });
      expect((await service.getJobAdmin(canceled.id)).status).toBe("canceled");
    } finally {
      closeSqlite(root);
      await rm(root, { recursive: true, force: true });
    }
  });

  it("delegates record creation and queueing to one RPC", async () => {
    const { service, operation, queueClient } = setup({
      data: [job],
      error: null,
    });

    await expect(
      service.createJob(user, {
        workspaceId: "workspace-1",
        jobType: "image_generation",
        payload: { prompt: "test" },
      }),
    ).resolves.toMatchObject({ id: "job-1", status: "queued" });

    expect(operation).toHaveBeenCalledWith("create_job_and_enqueue", {
      p_workspace_id: "workspace-1",
      p_project_id: null,
      p_canvas_id: null,
      p_session_id: null,
      p_thread_id: null,
      p_queue_name: "image_generation_jobs",
      p_job_type: "image_generation",
      p_payload: { prompt: "test" },
      p_created_by: "user-1",
    });
    expect(queueClient.send).not.toHaveBeenCalled();
  });

  it("maps an RPC failure without attempting a compensating delete", async () => {
    const { service, operation, queueClient } = setup({
      data: null,
      error: { message: "queue unavailable" },
    });

    await expect(
      service.createJob(user, {
        workspaceId: "workspace-1",
        jobType: "image_generation",
        payload: {},
      }),
    ).rejects.toMatchObject({ code: "job_create_failed", statusCode: 500 });
    expect(operation).toHaveBeenCalledTimes(1);
    expect(queueClient.send).not.toHaveBeenCalled();
  });

  it.each(["Could not detect file type", "Invalid inline image encoding"])(
    "treats %s as a malformed upload",
    async (message) => {
      const { service } = setup({ data: null, error: { message } });
      await expect(
        service.createJob(user, {
          workspaceId: "workspace-1",
          jobType: "image_generation",
          payload: {},
        }),
      ).rejects.toMatchObject({ statusCode: 400, code: "job_create_failed" });
    },
  );

  it("logs create failures, exposes file validation errors, and hides unknown details", async () => {
    const log = vi
      .spyOn(structuredLogger, "error")
      .mockImplementation(() => {});
    try {
      const invalidFile = setup({
        data: null,
        error: {
          code: "P0001",
          message:
            "File type mismatch: declared image/png, detected image/jpeg",
        },
      });
      await expect(
        invalidFile.service.createJob(user, {
          workspaceId: "workspace-1",
          canvasId: "canvas-1",
          jobType: "image_generation",
          payload: {},
        }),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: "上传文件类型校验失败，请重新上传正确格式的文件。",
      });
      expect(log).toHaveBeenCalledWith(
        "job_create_failed",
        expect.objectContaining({
          jobType: "image_generation",
          canvasId: "canvas-1",
          code: "P0001",
          message: expect.stringContaining("File type mismatch"),
        }),
      );

      const unknown = setup({
        data: null,
        error: { message: "private database detail" },
      });
      await expect(
        unknown.service.createJob(user, {
          workspaceId: "workspace-1",
          jobType: "image_generation",
          payload: {},
        }),
      ).rejects.toMatchObject({
        statusCode: 500,
        message: "Failed to create job record.",
      });
    } finally {
      log.mockRestore();
    }
  });
});
