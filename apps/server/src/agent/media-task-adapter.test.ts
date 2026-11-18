import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadServerEnv } from "../config/env.js";
import { OpenAIImageProvider } from "../generation/providers/openai-image.js";
import { registerAllProviders } from "../generation/providers/register-all.js";
import {
  clearProviders,
  registerImageProvider,
} from "../generation/providers/registry.js";
import { downloadImageBuffer } from "../generation/utils.js";
import { createMediaTaskAdapterFactory } from "./media-task-adapter.js";
import {
  createImageGenerateTool,
  runImageGenerate,
} from "./tools/image-generate.js";

vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn() }));
vi.mock("../generation/utils.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../generation/utils.js")>()),
  downloadImageBuffer: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.mocked(delay).mockImplementation(async (ms = 0) => {
    vi.setSystemTime(Date.now() + ms);
  });
});
afterEach(() => {
  clearProviders();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("returns actionable GIF validation to the Agent before creating or polling a job", async () => {
  const f = fixture();
  const fetchMock = vi.fn<typeof fetch>();
  const model = "relay:gpt-image-2.6-flare";
  registerImageProvider(
    new OpenAIImageProvider("key", "https://relay.example/v1", {
      name: "relay",
      models: [{ id: model, displayName: "Flare", description: "GIF model" }],
      fetch: fetchMock,
    }),
  );
  const result = await runImageGenerate(
    {
      ...f.input,
      model,
      outputFormat: "gif",
      resolution: "1k",
      providerOptions: { openai: { frameCount: 8 } },
    },
    undefined,
    f.tasks.submitImageJob,
  );
  expect(result).toMatchObject({
    errorCode: "invalid_gif_size",
    error: expect.stringContaining("尚未向供应商发起生成"),
  });
  expect(result.error).toContain("先说明");
  expect(f.createJob).not.toHaveBeenCalled();
  expect(f.getJobAdmin).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("lets the Agent submit a GIF job with an inferred image 2.6 alias", async () => {
  const f = fixture();
  const model = "relay/image:zhenzhen-image-g-v2.6-lowprice";
  registerImageProvider(
    new OpenAIImageProvider("key", "https://relay.example/v1", {
      name: "relay/image",
      models: [
        { id: model, displayName: "Lowprice", description: "Image model" },
      ],
      modelMap: { [model]: "zhenzhen-image-g-v2.6-lowprice" },
    }),
  );
  const submitImageJob = f.tasks.submitImageJob;
  if (!submitImageJob) throw new Error("Image job adapter unavailable");
  const tool = createImageGenerateTool({ submitImageJob });

  await tool.invoke({
    ...f.input,
    model,
    outputFormat: "gif",
    frameCount: 6,
    frameDurationMs: 400,
  });

  expect(f.createJob).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      payload: expect.objectContaining({
        model,
        output_format: "gif",
        resolution: "auto",
        quality: "high",
        frame_count: 6,
        frame_duration_ms: 400,
      }),
    }),
  );
});

function fixture() {
  const controller = new AbortController();
  const createJob = vi.fn().mockResolvedValue({ id: "job" });
  const getJobAdmin = vi.fn().mockResolvedValue({
    status: "succeeded",
    result: {
      asset_id: "asset",
      canvas_node_id: "agent-job",
      signed_url: "https://media.test/result",
      width: 1200,
      height: 800,
      mime_type: "image/webp",
    },
  });
  const uploadFile = vi.fn().mockResolvedValue({
    url: "http://localhost:4001/api/uploads/asset/file",
    asset: { id: "asset" },
  });
  const onCanvasSync = vi.fn();
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { id: "workspace" } }),
    maybeSingle: vi
      .fn()
      .mockResolvedValue({ data: { projects: { workspace_id: "workspace" } } }),
  };
  const tasks = createMediaTaskAdapterFactory({
    createUserClient: () => ({ from: () => query }) as never,
    jobService: { createJob, getJobAdmin } as never,
    uploadService: { uploadFile } as never,
    onCanvasSync,
  })({
    runId: "run",
    userId: "user",
    accessToken: "local",
    canvasId: "canvas",
    sessionId: "session",
    signal: controller.signal,
  });
  const input = { prompt: "Generate", title: "Image", model: "image-model" };
  return {
    controller,
    tasks,
    createJob,
    getJobAdmin,
    uploadFile,
    onCanvasSync,
    input,
  };
}

it("blocks stale Agent submissions after the plugin is disabled", async () => {
  const f = fixture();
  await expect(
    f.tasks.submitImageJob?.({
      ...f.input,
      model: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare",
    }),
  ).rejects.toThrow("No provider registered");
  await expect(
    f.tasks.submitVideoJob?.({
      prompt: "test",
      model: "ZHENZHEN/z-video:MiniMax-H3",
    }),
  ).rejects.toThrow("No provider registered");
  expect(f.createJob).not.toHaveBeenCalled();
});

it("preserves image idempotency, payload mapping and result metadata", async () => {
  const f = fixture();
  expect(
    await f.tasks.submitImageJob?.({
      ...f.input,
      inputImages: ["reference"],
      outputFormat: "png",
      providerOptions: {
        openai: {
          background: "transparent",
          complexity: "medium",
        },
      },
    }),
  ).toEqual({
    jobId: "job",
    assetId: "asset",
    canvasNodeId: "agent-job",
    imageUrl: "https://media.test/result",
    width: 1200,
    height: 800,
    mimeType: "image/webp",
  });
  await f.tasks.submitImageJob?.({
    ...f.input,
    title: "Different display title",
    inputImages: ["reference"],
    outputFormat: "png",
    background: "transparent",
    complexity: "medium",
  });
  expect(f.createJob.mock.calls[0]?.[1].idempotencyKey).toBe(
    f.createJob.mock.calls[1]?.[1].idempotencyKey,
  );
  expect(f.createJob.mock.calls[0]?.[1]).toMatchObject({
    workspaceId: "workspace",
    canvasId: "canvas",
    payload: {
      input_images: ["reference"],
      output_format: "png",
      background: "transparent",
      complexity: "medium",
    },
  });
});

it("hands slow images back to the background worker after the existing wait budget", async () => {
  const f = fixture();
  f.getJobAdmin.mockResolvedValue({ status: "running" });
  expect(await f.tasks.submitImageJob?.(f.input)).toEqual({
    jobId: "job",
    pending: true,
  });
  expect(Date.now()).toBe(60_000);
});

it("waits through retriable video failures and retains the ten-minute timeout", async () => {
  const f = fixture();
  f.getJobAdmin.mockResolvedValue({
    status: "failed",
    attempt_count: 1,
    max_attempts: 3,
  });
  expect(
    await f.tasks.submitVideoJob?.({ prompt: "Video", model: "video-model" }),
  ).toEqual({ jobId: "job", error: "Job timed out after 600s" });
  expect(Date.now()).toBe(600_000);
});

it.each(["canceled", "dead_letter", "failed"])(
  "returns terminal %s job failures",
  async (status) => {
    const f = fixture();
    f.getJobAdmin.mockResolvedValue({
      status,
      job_type: "image_generation",
      attempt_count: 3,
      max_attempts: 3,
      error_message: "Failed generation",
    });
    expect(await f.tasks.submitImageJob?.(f.input)).toEqual({
      jobId: "job",
      error: "Failed generation",
    });
  },
);

it("returns a worker-created workflow video and refreshes the canvas", async () => {
  const f = fixture();
  f.getJobAdmin.mockResolvedValue({
    status: "succeeded",
    result: {
      canvas_node_id: "agent-video-job",
      asset_id: "video-asset",
      signed_url: "https://media.test/result",
      width: 1200,
      height: 800,
      mime_type: "video/mp4",
    },
  });
  const result = await f.tasks.submitVideoJob?.({
    prompt: "Video",
    model: "video-model",
    title: "Title",
    inputImages: ["source"],
    enableAudio: true,
  });
  expect(result).toMatchObject({
    canvasNodeId: "agent-video-job",
    assetId: "video-asset",
    videoUrl: "https://media.test/result",
  });
  expect(f.onCanvasSync).toHaveBeenCalledWith("canvas", "run");
});

it("still returns generated video when canvas insertion fails", async () => {
  const f = fixture();
  f.getJobAdmin.mockResolvedValue({
    status: "succeeded",
    result: {
      canvas_insert_error: "素材已保存，画布不可用",
      signed_url: "https://media.test/result",
      width: 1200,
      height: 800,
      mime_type: "video/mp4",
    },
  });
  expect(
    await f.tasks.submitVideoJob?.({ prompt: "Video", model: "video-model" }),
  ).toMatchObject({
    videoUrl: "https://media.test/result",
    canvasInsertError: "素材已保存，画布不可用",
  });
  expect(f.onCanvasSync).not.toHaveBeenCalled();
});

it("reuses a video already inserted by the worker and only refreshes the canvas", async () => {
  registerAllProviders(
    loadServerEnv(
      {
        providerConnections: [
          {
            providerId: "ZHENZHEN",
            connectionId: "z-video",
            protocol: "openai-video",
            baseUrl: "https://api.seedance.nz/v1",
            apiKey: "test-key",
            capabilities: ["video"],
            models: ["zhenzhen-video-v31-fast"],
            enabled: true,
          },
        ],
      },
      {},
    ),
  );
  const f = fixture();
  const result = await f.tasks.submitVideoJob?.({
    prompt: "Video",
    model: "ZHENZHEN/z-video:zhenzhen-video-v31-fast",
    title: "A cat",
  });
  expect(result).toMatchObject({
    canvasNodeId: "agent-job",
    videoUrl: "https://media.test/result",
  });
  expect(f.onCanvasSync).toHaveBeenCalledWith("canvas", "run");
  expect(f.createJob).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      payload: expect.objectContaining({ title: "A cat" }),
    }),
  );
});

it("aborts polling promptly without canceling the worker's independent job", async () => {
  const f = fixture();
  vi.mocked(delay).mockImplementation(
    (_ms, _value, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener(
          "abort",
          () => reject(new Error("aborted")),
          { once: true },
        );
      }),
  );
  const pending = f.tasks.submitImageJob?.(f.input);
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  f.controller.abort();
  await expect(pending).rejects.toThrow("aborted");
  expect(f.getJobAdmin).not.toHaveBeenCalled();
});

it("passes cancellation into image downloads and avoids upload after cancellation", async () => {
  const f = fixture();
  vi.mocked(downloadImageBuffer).mockImplementation(async () => {
    f.controller.abort(new Error("Canceled download"));
    return Buffer.from("image");
  });
  await expect(
    f.tasks.persistImage?.(
      "https://image.test/generated",
      "image/png",
      "Prompt",
    ),
  ).rejects.toThrow("Canceled download");
  expect(downloadImageBuffer).toHaveBeenCalledWith(
    "https://image.test/generated",
    expect.any(String),
    f.controller.signal,
  );
  expect(f.uploadFile).not.toHaveBeenCalled();
});

it("does not insert a completed video after cancellation during a status query", async () => {
  const f = fixture();
  f.getJobAdmin.mockImplementation(async () => {
    f.controller.abort(new Error("Canceled status query"));
    return {
      status: "succeeded",
      result: { signed_url: "https://media.test/video" },
    };
  });
  await expect(
    f.tasks.submitVideoJob?.({ prompt: "Video", model: "video-model" }),
  ).rejects.toThrow("Canceled status query");
  expect(f.onCanvasSync).not.toHaveBeenCalled();
});

it("retries a failed result download without submitting a new generation", async () => {
  const f = fixture();
  vi.mocked(downloadImageBuffer)
    .mockReset()
    .mockRejectedValueOnce(new TypeError("Network failure"))
    .mockResolvedValue(Buffer.from("image"));
  expect(
    await f.tasks.persistImage?.(
      "https://image.test/generated",
      "image/png",
      "Prompt",
    ),
  ).toEqual({
    url: "http://localhost:4001/api/uploads/asset/file",
    assetId: "asset",
  });
  expect(downloadImageBuffer).toHaveBeenCalledTimes(2);
  expect(f.createJob).not.toHaveBeenCalled();
  expect(f.uploadFile).toHaveBeenCalledOnce();
  expect(delay).toHaveBeenCalledWith(1000, undefined, {
    signal: f.controller.signal,
  });
});

it("stops download retries after three attempts", async () => {
  const f = fixture();
  vi.mocked(downloadImageBuffer)
    .mockReset()
    .mockRejectedValue(new TypeError("Network failure"));
  await expect(
    f.tasks.persistImage?.(
      "https://image.test/generated",
      "image/png",
      "Prompt",
    ),
  ).rejects.toThrow("Network failure");
  expect(downloadImageBuffer).toHaveBeenCalledTimes(3);
  expect(f.uploadFile).not.toHaveBeenCalled();
  expect(Date.now()).toBe(3000);
});

it("does not retry malformed inline image data", async () => {
  const f = fixture();
  vi.mocked(downloadImageBuffer)
    .mockReset()
    .mockRejectedValue(new Error("Invalid image data"));
  await expect(
    f.tasks.persistImage?.(
      "data:image/png;base64,invalid",
      "image/png",
      "Prompt",
    ),
  ).rejects.toThrow("Invalid image data");
  expect(downloadImageBuffer).toHaveBeenCalledOnce();
  expect(delay).not.toHaveBeenCalled();
});

it("cancels during download retry backoff", async () => {
  const f = fixture();
  vi.mocked(downloadImageBuffer)
    .mockReset()
    .mockRejectedValue(new TypeError("Network failure"));
  vi.mocked(delay).mockImplementation(async (_ms, _value, options) => {
    f.controller.abort(new Error("Canceled retry"));
    options?.signal?.throwIfAborted();
  });
  await expect(
    f.tasks.persistImage?.(
      "https://image.test/generated",
      "image/png",
      "Prompt",
    ),
  ).rejects.toThrow("Canceled retry");
  expect(downloadImageBuffer).toHaveBeenCalledOnce();
  expect(f.uploadFile).not.toHaveBeenCalled();
});
