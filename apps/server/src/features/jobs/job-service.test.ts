import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser } from "../../supabase/user.js";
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
  const rpc = vi.fn().mockResolvedValue(rpcResult);
  const client = { rpc };
  const pgmq = { send: vi.fn() };
  const service = createJobService({
    createUserClient: () => client as never,
    getAdminClient: () => ({}) as never,
  });
  return { service, rpc, pgmq };
}

describe("job service atomic creation", () => {
  it("delegates record creation and queueing to one RPC", async () => {
    const { service, rpc, pgmq } = setup({ data: [job], error: null });

    await expect(
      service.createJob(user, {
        workspaceId: "workspace-1",
        jobType: "image_generation",
        payload: { prompt: "test" },
      }),
    ).resolves.toMatchObject({ id: "job-1", status: "queued" });

    expect(rpc).toHaveBeenCalledWith("create_job_and_enqueue", {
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
    expect(pgmq.send).not.toHaveBeenCalled();
  });

  it("maps an RPC failure without attempting a compensating delete", async () => {
    const { service, rpc, pgmq } = setup({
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
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(pgmq.send).not.toHaveBeenCalled();
  });
});
