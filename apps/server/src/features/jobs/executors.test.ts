import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { closeSqlite } from "../../database/sqlite-connection.js";

const mocks = vi.hoisted(() => ({
  applyWatermark: vi.fn(async (buffer: Buffer) => buffer),
  downloadImageBuffer: vi.fn(async () => Buffer.from("image")),
  imageProviderGenerate: vi.fn(async () => ({
    height: 20,
    mimeType: "image/png",
    url: "https://provider/image.png",
    width: 10,
  })),
  imageMetadataFormat: "png" as string,
  generateVideo: vi.fn(async () => ({
    durationSeconds: 3,
    height: 200,
    mimeType: "video/mp4",
    url: "data:video/mp4;base64,dmlkZW8=",
    width: 100,
  })),
}));
const { applyWatermark, downloadImageBuffer, generateVideo } = mocks;

vi.mock("../../generation/image-generation.js", () => ({
  assertImageOutputFormatSupported: vi.fn(),
  generateImage: vi.fn(),
}));
vi.mock("sharp", () => ({
  default: vi.fn(() => ({
    metadata: vi.fn(async () => ({
      width: 10,
      height: 20,
      format: mocks.imageMetadataFormat,
    })),
  })),
}));
vi.mock("../../generation/utils.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../generation/utils.js")>()),
  downloadImageBuffer: mocks.downloadImageBuffer,
  getImageDimensions: () => ({ width: 10, height: 20 }),
}));

vi.mock("../../generation/video-generation.js", () => ({
  generateVideo: mocks.generateVideo,
}));
vi.mock("../../generation/providers/registry.js", () => ({
  getAvailableImageModels: () => [],
  getVideoProvider: vi.fn(() => ({ generate: mocks.generateVideo })),
  getDefaultImageModelId: () => "image-model",
  getImageProvider: vi.fn(() => ({ generate: mocks.imageProviderGenerate })),
  resolveImageProviderName: () => "image-provider",
  resolveVideoProviderName: () => "video-provider",
}));

import {
  getImageProvider,
  getVideoProvider,
} from "../../generation/providers/registry.js";
import { ZhenzhenImageProvider } from "../../providers/zhenzhen/zhenzhen-adapter.js";
import { ZhenzhenVideoProvider } from "../../providers/zhenzhen/zhenzhen-video-adapter.js";
import { getZhenzhenVideoModel } from "../../providers/zhenzhen/zhenzhen-video-models.js";
import { getExecutor } from "./job-executor.js";
import "./executors/image-generation.js";
import "./executors/video-generation.js";

const jobId = "00000000-0000-0000-0000-000000000020";
const userId = "00000000-0000-0000-0000-000000000021";
const workspaceId = "00000000-0000-0000-0000-000000000022";

function adminClient(
  jobPayload: Record<string, unknown> = { prompt: "make it" },
  jobFields: Record<string, unknown> = {},
) {
  const tableQuery = (table: string) => {
    // biome-ignore lint/suspicious/noExplicitAny: dynamic Supabase query test double
    const query: Record<string, any> = {};
    for (const method of ["select", "eq", "insert", "update"])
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
            ...jobFields,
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
  it("persists a ZHENZHEN task before polling, retries 503, and resumes without another paid submission", async () => {
    vi.useFakeTimers();
    const previousFormat = mocks.imageMetadataFormat;
    mocks.imageMetadataFormat = "gif";
    try {
      const model = "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare";
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          Response.json({ task_id: "z-task-1", status: "queued" }),
        )
        .mockResolvedValueOnce(
          new Response("temporary outage", { status: 503 }),
        )
        .mockImplementation(async () =>
          Response.json({
            data: {
              status: "SUCCESS",
              result_url: "https://provider/original.gif",
            },
          }),
        );
      const provider = new ZhenzhenImageProvider("existing-key", {
        name: "ZHENZHEN/z-image",
        models: [
          {
            id: model,
            model: "zhenzhen-image-g-v2.6-flare",
            displayName: "Flare",
            description: "test",
          },
        ],
        fetch: fetchImpl,
      });
      const generate = vi.spyOn(provider, "generate");
      vi.mocked(getImageProvider).mockReturnValueOnce(provider);
      const admin = adminClient({
        prompt: "A red ball",
        model,
        output_format: "gif",
        resolution: "auto",
        provider_options: { openai: { frameCount: 6, frameDurationMs: 300 } },
      });
      const executor = getExecutor("image_generation");
      assert(executor);
      const pending = executor(jobId, {}, context(admin));
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchImpl).toHaveBeenCalledOnce();
      expect(
        JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)),
      ).toMatchObject({ frame_count: 6, frame_duration_ms: 300 });
      const writes = (
        admin as { from: ReturnType<typeof vi.fn> }
      ).from.mock.results.flatMap((call) =>
        (
          call.value as { update: ReturnType<typeof vi.fn> }
        ).update.mock.calls.map((args) => args[0]),
      );
      expect(writes).toContainEqual(
        expect.objectContaining({ vendor_prediction_id: "z-task-1" }),
      );
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(pending).resolves.toMatchObject({
        asset_id: "asset-1",
        mime_type: "image/gif",
        object_path: `${workspaceId}/generated/${jobId}.gif`,
      });
      expect(generate).not.toHaveBeenCalled();
      expect(fetchImpl).toHaveBeenCalledTimes(3);
      vi.mocked(getImageProvider).mockReturnValueOnce(provider);
      const resumed = await executor(
        jobId,
        {},
        context(
          adminClient(
            {
              prompt: "A red ball",
              model,
              output_format: "gif",
              resolution: "auto",
              provider_options: {
                zhenzhen: {
                  size: "512x512",
                  frameCount: 6,
                  frameDurationMs: 3000,
                },
              },
            },
            {
              attempt_count: 2,
              vendor_name: "ZHENZHEN/z-image",
              vendor_prediction_id: "z-task-1",
              vendor_prediction_created_at: new Date().toISOString(),
            },
          ),
        ),
      );
      expect(resumed).toMatchObject({ mime_type: "image/gif" });
      expect(
        fetchImpl.mock.calls.filter((call) => call[1]?.method === "POST"),
      ).toHaveLength(1);
    } finally {
      mocks.imageMetadataFormat = previousFormat;
      vi.useRealTimers();
    }
  });
  it("resumes the same provider prediction after a worker restart", async () => {
    const createPrediction = vi.fn();
    const getPrediction = vi.fn(async () => ({
      id: "pred-1",
      status: "succeeded" as const,
      output: "https://provider/image.png",
    }));
    vi.mocked(getImageProvider).mockReturnValueOnce({
      name: "image-provider",
      models: [],
      generate: vi.fn(),
      createPrediction,
      getPrediction,
    });
    const executor = getExecutor("image_generation");
    assert(executor);
    const result = await executor(
      jobId,
      {},
      context(
        adminClient(
          { prompt: "make it" },
          {
            attempt_count: 2,
            generation_started_at: new Date().toISOString(),
            vendor_prediction_id: "pred-1",
            vendor_prediction_created_at: new Date().toISOString(),
          },
        ),
      ),
    );
    expect(result).toMatchObject({ asset_id: "asset-1" });
    expect(createPrediction).not.toHaveBeenCalled();
    expect(getPrediction).toHaveBeenCalledExactlyOnceWith("pred-1");
  });

  it("reports download failures without calling the provider again", async () => {
    const generate = vi.fn();
    vi.mocked(getImageProvider).mockReturnValueOnce({
      name: "image-provider",
      models: [],
      generate,
    });
    mocks.downloadImageBuffer.mockRejectedValueOnce(new Error("CDN offline"));
    const executor = getExecutor("image_generation");
    assert(executor);
    await expect(
      executor(
        jobId,
        {},
        context(
          adminClient(
            { prompt: "make it" },
            {
              vendor_output: {
                url: "https://provider/image.png",
                mime_type: "image/png",
                width: 10,
                height: 20,
              },
            },
          ),
        ),
      ),
    ).rejects.toMatchObject({
      code: "image_download_failed",
      message: "图片下载失败：CDN offline",
    });
    expect(generate).not.toHaveBeenCalled();
  });

  it("stops an expired prediction after the original 30 minute deadline", async () => {
    const createPrediction = vi.fn();
    const getPrediction = vi.fn();
    vi.mocked(getImageProvider).mockReturnValueOnce({
      name: "image-provider",
      models: [],
      generate: vi.fn(),
      createPrediction,
      getPrediction,
    });
    const executor = getExecutor("image_generation");
    assert(executor);
    await expect(
      executor(
        jobId,
        {},
        context(
          adminClient(
            { prompt: "make it" },
            {
              vendor_prediction_id: "pred-1",
              vendor_prediction_created_at: new Date(
                Date.now() - 31 * 60 * 1000,
              ).toISOString(),
            },
          ),
        ),
      ),
    ).rejects.toMatchObject({ code: "provider_timeout" });
    expect(createPrediction).not.toHaveBeenCalled();
    expect(getPrediction).not.toHaveBeenCalled();
  });

  it("never resubmits a generation interrupted before its task ID was saved", async () => {
    const generate = vi.fn();
    vi.mocked(getImageProvider).mockReturnValueOnce({
      name: "image-provider",
      models: [],
      generate,
    });
    const executor = getExecutor("image_generation");
    assert(executor);
    await expect(
      executor(
        jobId,
        {},
        context(
          adminClient(
            { prompt: "make it" },
            { generation_started_at: new Date().toISOString() },
          ),
        ),
      ),
    ).rejects.toMatchObject({ code: "provider_recovery_unavailable" });
    expect(generate).not.toHaveBeenCalled();
  });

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
    expect(mocks.imageProviderGenerate).toHaveBeenCalledWith(
      expect.objectContaining({ model: "image-model", prompt: "make it" }),
    );
    expect(applyWatermark).not.toHaveBeenCalled();
  });

  it("returns workflow results without inserting Excalidraw elements", async () => {
    const executor = getExecutor("image_generation");
    assert(executor);
    const admin = adminClient(
      { prompt: "workflow image", node_id: "generator" },
      { canvas_id: "workflow-canvas" },
    );
    const result = await executor(jobId, {}, context(admin));
    expect(result).toMatchObject({
      asset_id: "asset-1",
      width: 10,
      height: 20,
    });
    expect((admin as { from: unknown }).from).not.toHaveBeenCalledWith(
      "canvases",
    );
  });

  it("returns workflow video results without inserting Excalidraw elements", async () => {
    const executor = getExecutor("video_generation");
    assert(executor);
    const admin = adminClient(
      { prompt: "animate the image", node_id: "video" },
      { canvas_id: "workflow-canvas" },
    );
    const result = await executor(jobId, {}, context(admin));
    expect(result).toMatchObject({
      asset_id: "asset-1",
      mime_type: "video/mp4",
    });
    expect((admin as { from: unknown }).from).not.toHaveBeenCalledWith(
      "canvases",
    );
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

  it("preserves independent image parameters from the stored queue payload", async () => {
    const executor = getExecutor("image_generation");
    if (!executor) throw new Error("image executor was not registered");
    await executor(
      jobId,
      {},
      context(
        adminClient({
          prompt: "A cat",
          ratio: "custom",
          custom_ratio: "1.78",
          resolution: "1k",
          quality: "high",
          api_version: "v2",
          output_format: "webp",
          background: "transparent",
          output_compression: 0,
          complexity: "medium",
        }),
      ),
    );
    expect(mocks.imageProviderGenerate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ratio: "custom",
        customRatio: "1.78",
        resolution: "1k",
        quality: "high",
        apiVersion: "v2",
        outputFormat: "webp",
        providerOptions: {
          openai: {
            background: "transparent",
            outputCompression: 0,
            complexity: "medium",
          },
        },
      }),
    );
  });

  it("persists queued GIF output with animation options and a GIF file extension", async () => {
    const root = await mkdtemp(join(tmpdir(), "loomic-gif-executor-"));
    const executor = getExecutor("image_generation");
    if (!executor) throw new Error("image executor was not registered");
    mocks.imageMetadataFormat = "gif";
    mocks.imageProviderGenerate.mockImplementationOnce(async () => ({
      height: 20,
      mimeType: "image/gif",
      url: "https://provider/image.gif",
      width: 10,
    }));
    try {
      const result = await executor(
        jobId,
        {},
        context(
          adminClient({
            prompt: "A looping cat",
            model: "openai/official:gpt-image-2.6-sunburst",
            output_format: "gif",
            frame_count: 6,
            frame_duration_ms: 150,
          }),
          { authMode: "local", localStorageRoot: root, port: 3001 },
        ),
      );

      expect(mocks.imageProviderGenerate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          model: "openai/official:gpt-image-2.6-sunburst",
          outputFormat: "gif",
          resolution: "auto",
          quality: "high",
          providerOptions: { openai: { frameCount: 6, frameDurationMs: 150 } },
        }),
      );
      expect(result).toMatchObject({ mime_type: "image/gif" });
      const files = await readdir(root, { recursive: true });
      expect(files.some((file) => file.endsWith(".gif"))).toBe(true);
    } finally {
      mocks.imageMetadataFormat = "png";
      await rm(root, { force: true, recursive: true });
    }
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

it("resumes a persisted video download after restart without resubmission or duplicate canvas elements", async () => {
  const { LOCAL_USER_ID, LOCAL_WORKSPACE_ID } = await import("@loomic/shared");
  const { loadServerEnv } = await import("../../config/env.js");
  const { createLocalClient } = await import("../../local-client.js");
  const { createJobService } = await import("./job-service.js");
  const { createFileQueue } = await import("../../queue/file-queue.js");
  const { processMessage } = await import("../../worker.js");
  const root = await mkdtemp(join(tmpdir(), "loomic-video-restart-"));
  const env = loadServerEnv(
    { dataRoot: root, localStorageRoot: join(root, "storage") },
    {},
  );
  const profile = getZhenzhenVideoModel("zhenzhen-video-v31-fast");
  assert(profile);
  const model = `ZHENZHEN/z-video:${profile.model}`;
  const vendorFetch = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id: "video-task" }))
    .mockResolvedValueOnce(
      Response.json({
        status: "completed",
        metadata: { url: "https://cdn/video.mp4" },
      }),
    );
  const provider = new ZhenzhenVideoProvider("key", {
    name: "ZHENZHEN/z-video",
    models: [{ ...profile, id: model }],
    fetch: vendorFetch,
  });
  vi.mocked(getVideoProvider).mockReturnValue(provider);
  const download = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error("Connection reset"))
    .mockImplementation(async () => new Response(Buffer.from("video")));
  vi.stubGlobal("fetch", download);
  const queue = createFileQueue(root);
  try {
    const client = createLocalClient(env);
    await client.operation("bootstrap_local_viewer");
    const created = await client.operation("create_project_with_canvas_local", {
      p_user_id: LOCAL_USER_ID,
      p_workspace_id: LOCAL_WORKSPACE_ID,
      p_name: "Video",
      p_slug: "video",
    });
    const { canvas } = created.data as { canvas: { id: string } };
    const service = createJobService({
      createUserClient: () => client,
      getAdminClient: () => client,
    });
    const job = await service.createJob(
      {
        id: LOCAL_USER_ID,
        accessToken: "local",
        email: "local@user",
        userMetadata: {},
      },
      {
        workspaceId: LOCAL_WORKSPACE_ID,
        canvasId: canvas.id,
        jobType: "video_generation",
        payload: { prompt: "A cat walks", model, duration: 8 },
      },
    );
    const [message] = await queue.read("video_generation_jobs", 300, 1);
    assert(message);
    const ctx = {
      env,
      jobService: service,
      queueClient: queue,
      getAdminClient: () => client,
      queue: "video_generation_jobs",
      msgId: message.msg_id,
      renewVt: async () => {},
    };
    await processMessage("video_generation_jobs", message, ctx, "test");
    const interrupted = await service.getJobAdmin(job.id);
    expect(interrupted).toMatchObject({
      status: "failed",
      vendor_prediction_id: "video-task",
    });
    const persisted = await client
      .from("background_jobs")
      .select("vendor_output")
      .eq("id", job.id)
      .single();
    expect(persisted.data?.vendor_output).toMatchObject({
      url: "https://cdn/video.mp4",
    });
    closeSqlite(root);
    const reopened = createLocalClient(env);
    const resumedService = createJobService({
      createUserClient: () => reopened,
      getAdminClient: () => reopened,
    });
    const resumedContext = {
      ...ctx,
      jobService: resumedService,
      getAdminClient: () => reopened,
    };
    await processMessage(
      "video_generation_jobs",
      message,
      resumedContext,
      "test",
    );
    const completed = await resumedService.getJobAdmin(job.id);
    expect(completed).toMatchObject({ status: "succeeded", attempt_count: 2 });
    expect(vendorFetch).toHaveBeenCalledTimes(2);
    expect(download).toHaveBeenCalledTimes(2);
    const executor = getExecutor("video_generation");
    assert(executor);
    await executor(job.id, {}, resumedContext);
    expect(vendorFetch).toHaveBeenCalledTimes(2);
    expect(reopened.database.rows("asset_objects")).toHaveLength(1);
    const stored = await reopened
      .from("canvases")
      .select("content")
      .eq("id", canvas.id)
      .single();
    expect(stored.data?.content).toMatchObject({
      elements: [
        expect.objectContaining({
          type: "embeddable",
          customData: expect.objectContaining({ jobId: job.id }),
        }),
      ],
    });
    const content = stored.data?.content as { elements: unknown[] };
    expect(content.elements).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
    vi.mocked(getVideoProvider).mockImplementation(
      () => ({ generate: mocks.generateVideo }) as never,
    );
    await queue.shutdown();
    closeSqlite(root);
    await rm(root, { recursive: true, force: true });
  }
});

it.each(["excalidraw", "workflow"] as const)(
  "persists a queued image job in a %s canvas across client restarts",
  async (canvasType) => {
    const { LOCAL_USER_ID, LOCAL_WORKSPACE_ID } = await import(
      "@loomic/shared"
    );
    const { loadServerEnv } = await import("../../config/env.js");
    const { createLocalClient } = await import("../../local-client.js");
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
      const created = await client.operation(
        "create_project_with_canvas_local",
        {
          p_user_id: LOCAL_USER_ID,
          p_workspace_id: LOCAL_WORKSPACE_ID,
          p_name: "Late image",
          p_slug: "late-image",
          p_canvas_type: canvasType,
          ...(canvasType === "workflow"
            ? {
                p_canvas_content: {
                  format: "loomic-workflow",
                  version: 1,
                  nodes: [],
                  edges: [],
                  viewport: { x: 0, y: 0, zoom: 1 },
                },
              }
            : {}),
        },
      );
      assert(created.data);
      const { canvas } = created.data as { canvas: { id: string } };
      const job = await service.createJob(user, {
        workspaceId: LOCAL_WORKSPACE_ID,
        canvasId: canvas.id,
        jobType: "image_generation",
        payload: { prompt: "test", title: "Late image" },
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
      const output = result.data.result as {
        object_path: string;
        asset_id: string;
        canvas_element_id?: string;
        canvas_node_id?: string;
      };
      const saved = await reopened
        .from("canvases")
        .select("content")
        .eq("id", canvas.id)
        .single();
      expect(saved.error).toBeNull();
      if (canvasType === "workflow") {
        expect(saved.data?.content).toMatchObject({
          format: "loomic-workflow",
          nodes: [
            expect.objectContaining({
              id: output.canvas_node_id,
              type: "image-generator",
              data: expect.objectContaining({
                outputs: [
                  expect.objectContaining({
                    assetId: output.asset_id,
                    jobId: job.id,
                  }),
                ],
              }),
            }),
          ],
        });
      } else
        expect(saved.data?.content).toMatchObject({
          elements: [
            expect.objectContaining({
              id: output.canvas_element_id,
              type: "image",
              customData: expect.objectContaining({
                assetId: output.asset_id,
                jobId: job.id,
              }),
            }),
          ],
        });
      expect(reopened.database.rows("asset_references")).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ asset_id: output.asset_id }),
        ]),
      );
      const executor = getExecutor("image_generation");
      assert(executor);
      const again = await executor(job.id, {}, {
        env,
        getAdminClient: () => reopened,
        renewVt: async () => {},
      } as never);
      expect(
        canvasType === "workflow"
          ? again.canvas_node_id
          : again.canvas_element_id,
      ).toBe(
        canvasType === "workflow"
          ? output.canvas_node_id
          : output.canvas_element_id,
      );
      expect(
        (
          await reopened
            .from("canvases")
            .select("content")
            .eq("id", canvas.id)
            .single()
        ).data?.content,
      ).toEqual(saved.data?.content);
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
      closeSqlite(root);
      await rm(root, { recursive: true, force: true });
    }
  },
);
