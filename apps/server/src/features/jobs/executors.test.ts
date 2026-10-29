import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  applyWatermark: vi.fn(async (buffer: Buffer) => buffer),
  downloadImageBuffer: vi.fn(async () => Buffer.from("image")),
  generateImage: vi.fn(async () => ({
    height: 20,
    mimeType: "image/png",
    url: "https://provider/image.png",
    width: 10,
  })),
  generateVideo: vi.fn(async () => ({
    durationSeconds: 3,
    height: 200,
    mimeType: "video/mp4",
    url: "data:video/mp4;base64,dmlkZW8=",
    width: 100,
  })),
}));
const { applyWatermark, downloadImageBuffer, generateImage, generateVideo } =
  mocks;

vi.mock("../../generation/image-generation.js", () => ({
  generateImage: mocks.generateImage,
}));
vi.mock("../../generation/utils.js", () => ({
  downloadImageBuffer: mocks.downloadImageBuffer,
}));

vi.mock("../../generation/video-generation.js", () => ({
  generateVideo: mocks.generateVideo,
}));
vi.mock("../../generation/providers/registry.js", () => ({
  getDefaultImageModelId: () => "image-model",
  resolveImageProviderName: () => "image-provider",
  resolveVideoProviderName: () => "video-provider",
}));

import { getExecutor } from "./job-executor.js";
import "./executors/image-generation.js";
import "./executors/video-generation.js";

const jobId = "00000000-0000-0000-0000-000000000020";
const userId = "00000000-0000-0000-0000-000000000021";
const workspaceId = "00000000-0000-0000-0000-000000000022";

function adminClient(
  jobPayload: Record<string, unknown> = { prompt: "make it" },
) {
  const tableQuery = (table: string) => {
    // biome-ignore lint/suspicious/noExplicitAny: dynamic Supabase query test double
    const query: Record<string, any> = {};
    for (const method of ["select", "eq", "insert"])
      query[method] = vi.fn(() => query);
    query.single = vi.fn(async () => {
      if (table === "background_jobs") {
        return {
          data: {
            canvas_id: null,
            created_by: userId,
            payload: jobPayload,
            session_id: null,
            workspace_id: workspaceId,
          },
          error: null,
        };
      }
      return { data: { id: "asset-1" }, error: null };
    });
    query.maybeSingle = vi.fn(async () => ({
      data: { plan: "pro" },
      error: null,
    }));
    return query;
  };
  const storage = {
    from: vi.fn(() => ({
      createSignedUrl: vi.fn(async () => ({
        data: { signedUrl: "https://signed" },
        error: null,
      })),
      upload: vi.fn(async () => ({ error: null })),
    })),
  };
  return {
    from: vi.fn((table: string) => tableQuery(table)),
    storage,
  } as never;
}

function context(admin: unknown, env: Record<string, unknown> = {}) {
  return {
    env,
    getAdminClient: () => admin,
    jobService: {},
    msgId: 1,
    queueClient: {},
    queue: "generation",
    renewVt: vi.fn(async () => undefined),
  } as never;
}

describe("generation job executors", () => {
  it("persists generated images and applies free-plan watermark rules", async () => {
    const executor = getExecutor("image_generation");
    expect(executor).toBeDefined();
    if (!executor) throw new Error("image executor was not registered");
    const result = await executor(jobId, {}, context(adminClient()));
    expect(result).toMatchObject({
      asset_id: "asset-1",
      signed_url: "https://signed",
      width: 10,
    });
    expect(generateImage).toHaveBeenCalledWith(
      "image-provider",
      expect.objectContaining({ model: "image-model", prompt: "make it" }),
    );
    expect(applyWatermark).not.toHaveBeenCalled();
  });

  it("fails clearly when an image job row has no prompt or row", async () => {
    const executor = getExecutor("image_generation");
    if (!executor) throw new Error("image executor was not registered");
    await expect(
      executor(
        jobId,
        {},
        context({
          from: vi.fn(() => ({
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn(async () => ({ data: null })),
              })),
            })),
          })),
        }),
      ),
    ).rejects.toThrow("not found in database");
    await expect(executor(jobId, {}, context(adminClient({})))).rejects.toThrow(
      "has no prompt",
    );
  });

  it("persists data URI videos and wraps provider failures", async () => {
    const executor = getExecutor("video_generation");
    expect(executor).toBeDefined();
    if (!executor) throw new Error("video executor was not registered");
    const result = await executor(
      jobId,
      {},
      context(adminClient({ prompt: "animate" })),
    );
    expect(result).toMatchObject({
      asset_id: "asset-1",
      duration_seconds: 3,
      mime_type: "video/mp4",
    });
    expect(generateVideo).toHaveBeenCalledWith(
      "video-provider",
      expect.objectContaining({ prompt: "animate" }),
    );
    generateVideo.mockRejectedValueOnce(new Error("provider down"));
    await expect(executor(jobId, {}, context(adminClient()))).rejects.toThrow(
      "Video generation failed for model",
    );
  });

  it("persists generated media in local storage", async () => {
    const root = await mkdtemp(join(tmpdir(), "loomic-executor-"));
    try {
      const env = {
        authMode: "local",
        localStorageRoot: root,
        port: 3001,
      };

      const imageExecutor = getExecutor("image_generation");
      const videoExecutor = getExecutor("video_generation");
      if (!imageExecutor || !videoExecutor) {
        throw new Error("generation executors were not registered");
      }

      const image = await imageExecutor(jobId, {}, context(adminClient(), env));
      const video = await videoExecutor(
        jobId,
        {},
        context(adminClient({ prompt: "animate" }), env),
      );

      expect(image).toMatchObject({
        signed_url: "http://localhost:3001/api/uploads/asset-1/file",
      });
      expect(video).toMatchObject({
        signed_url: "http://localhost:3001/api/uploads/asset-1/file",
      });
      const files = await readdir(root, { recursive: true });
      expect(files.some((file) => file.endsWith(".png"))).toBe(true);
      expect(files.some((file) => file.endsWith(".mp4"))).toBe(true);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});

it("persists a queued image job, its media and result across client restarts", async () => {
  const { LOCAL_USER_ID, LOCAL_WORKSPACE_ID } = await import("@loomic/shared");
  const { loadServerEnv } = await import("../../config/env.js");
  const { createLocalClient } = await import("../../database/admin.js");
  const { createJobService } = await import("./job-service.js");
  const { createFileQueue } = await import("../../queue/file-queue.js");
  const { processMessage } = await import("../../worker.js");
  const { readLocalAsset } = await import("../uploads/upload-service.js");
  const root = await mkdtemp(join(tmpdir(), "loomic-job-restart-"));
  const env = loadServerEnv(
    { dataRoot: root, localStorageRoot: join(root, "storage") },
    {},
  );
  try {
    const client = createLocalClient(env);
    await client.operation("bootstrap_local_viewer");
    const service = createJobService({
      createUserClient: () => client,
      getAdminClient: () => client,
    });
    const user = {
      id: LOCAL_USER_ID,
      accessToken: "local",
      email: "local@user",
      userMetadata: {},
    };
    const job = await service.createJob(user, {
      workspaceId: LOCAL_WORKSPACE_ID,
      jobType: "image_generation",
      payload: { prompt: "test" },
    });
    const queue = createFileQueue(root);
    const [msg] = await queue.read("image_generation_jobs", 120, 1);
    assert(msg);
    await processMessage(
      "image_generation_jobs",
      msg,
      {
        env,
        jobService: service,
        queueClient: queue,
        getAdminClient: () => client,
        queue: "image_generation_jobs",
        msgId: msg.msg_id,
        renewVt: async () => {},
      },
      "test",
    );
    const reopened = createLocalClient(env);
    const result = await reopened
      .from("background_jobs")
      .select("*")
      .eq("id", job.id)
      .single();
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({
      status: "succeeded",
      attempt_count: 1,
    });
    assert(result.data);
    const output = result.data.result as { object_path: string };
    expect(
      await readLocalAsset(
        env.localStorageRoot,
        "project-assets",
        output.object_path,
      ),
    ).toEqual(Buffer.from("image"));
    expect(
      await createFileQueue(root).read("image_generation_jobs", 120, 1),
    ).toEqual([]);
    await queue.shutdown();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
