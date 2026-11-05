import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { insertVideoElement } from "../features/canvas/canvas-element-writer.js";
import { downloadImageBuffer } from "../generation/utils.js";
import { createMediaTaskAdapterFactory } from "./media-task-adapter.js";

vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn() }));
vi.mock("../features/canvas/canvas-element-writer.js", () => ({
  insertVideoElement: vi.fn(),
}));
vi.mock("../generation/utils.js", () => ({ downloadImageBuffer: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.mocked(delay).mockImplementation(async (ms = 0) => {
    vi.setSystemTime(Date.now() + ms);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function fixture() {
  const controller = new AbortController();
  const createJob = vi.fn().mockResolvedValue({ id: "job" });
  const getJobAdmin = vi.fn().mockResolvedValue({
    status: "succeeded",
    result: {
      asset_id: "asset",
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

it("preserves image idempotency, payload mapping and result metadata", async () => {
  const f = fixture();
  expect(
    await f.tasks.submitImageJob?.({
      ...f.input,
      inputImages: ["reference"],
      outputFormat: "png",
    }),
  ).toEqual({
    jobId: "job",
    assetId: "asset",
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
  });
  expect(f.createJob.mock.calls[0]?.[1].idempotencyKey).toBe(
    f.createJob.mock.calls[1]?.[1].idempotencyKey,
  );
  expect(f.createJob.mock.calls[0]?.[1]).toMatchObject({
    workspaceId: "workspace",
    canvasId: "canvas",
    payload: { input_images: ["reference"], output_format: "png" },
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

it("inserts a completed video and notifies through the injected callback", async () => {
  const f = fixture();
  vi.mocked(insertVideoElement).mockResolvedValue({
    elementId: "video-element",
  } as never);
  const result = await f.tasks.submitVideoJob?.({
    prompt: "Video",
    model: "video-model",
    title: "Title",
    inputImages: ["source"],
    enableAudio: true,
  });
  expect(result).toMatchObject({
    elementId: "video-element",
    videoUrl: "https://media.test/result",
  });
  expect(insertVideoElement).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ canvasId: "canvas", title: "Title" }),
  );
  expect(f.onCanvasSync).toHaveBeenCalledWith("canvas", "run");
});

it("still returns generated video when canvas insertion fails", async () => {
  const f = fixture();
  vi.mocked(insertVideoElement).mockRejectedValue(
    new Error("Canvas unavailable"),
  );
  expect(
    await f.tasks.submitVideoJob?.({ prompt: "Video", model: "video-model" }),
  ).toMatchObject({ videoUrl: "https://media.test/result" });
  expect(f.onCanvasSync).not.toHaveBeenCalled();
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
  expect(insertVideoElement).not.toHaveBeenCalled();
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
