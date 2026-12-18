import { afterEach, describe, expect, it, vi } from "vitest";
import { createFastifyFixture } from "../helpers/fastify-fixture.js";

const generatePreparedImage = vi.hoisted(() => vi.fn());
const downloadImageBuffer = vi.hoisted(() => vi.fn());
const getDefaultImageModelId = vi.hoisted(() => vi.fn(() => "image-model"));
const resolveImageProviderName = vi.hoisted(() => vi.fn(() => "test-provider"));
const getImageProvider = vi.hoisted(() => vi.fn(() => ({})));
const getVideoProvider = vi.hoisted(() =>
  vi.fn((): Record<string, unknown> => ({})),
);
const resolveVideoProviderName = vi.hoisted(() =>
  vi.fn(() => "ZHENZHEN/z-video"),
);
const assertImageOutputFormatSupported = vi.hoisted(() => vi.fn());

vi.mock("../../../apps/server/src/generation/image-generation.js", () => ({
  generatePreparedImage,
  assertImageOutputFormatSupported,
}));
vi.mock(
  "../../../apps/server/src/generation/utils.js",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../../apps/server/src/generation/utils.js")
    >()),
    downloadImageBuffer,
  }),
);
vi.mock("../../../apps/server/src/generation/providers/registry.js", () => ({
  getDefaultImageModelId,
  getAvailableImageModels: () => [],
  resolveImageProviderName,
  getImageProvider,
  getVideoProvider,
  getAvailableVideoModels: () => [
    {
      id: "test-video",
      provider: "test-video",
      displayName: "Test",
      description: "Test",
    },
    {
      id: "ZHENZHEN/z-video:zhenzhen-video-g-omni-1.2-flash-lowprice",
      provider: "ZHENZHEN/z-video",
      displayName: "Omni",
      description: "Omni",
    },
  ],
  getDefaultVideoModelId: () => "test-video",
  resolveVideoProviderName,
}));

import { registerGenerateRoutes } from "../../../apps/server/src/http/generate.js";

const user = {
  accessToken: "token",
  email: "maker@example.com",
  id: "user-1",
  userMetadata: {},
};
const viewer = {
  membership: { role: "owner", userId: "user-1", workspaceId: "workspace-1" },
  profile: {
    id: "user-1",
    email: user.email,
    displayName: "Maker",
    avatarUrl: null,
  },
  workspace: {
    id: "workspace-1",
    name: "Maker",
    ownerUserId: "user-1",
    type: "personal",
  },
};
const fastify = createFastifyFixture();

afterEach(async () => {
  vi.clearAllMocks();
  getVideoProvider.mockReset().mockReturnValue({});
  vi.useRealTimers();
  await fastify.close();
});

function services(overrides: Record<string, unknown> = {}) {
  const auth = { authenticate: vi.fn(async () => user) };
  const viewerService = { ensureViewer: vi.fn(async () => viewer) };
  const uploadService = {
    uploadFile: vi.fn(async (_user: unknown, _input: unknown) => ({
      url: "https://signed.example/image.png",
      asset: { id: "asset-1" },
    })),
  };

  return {
    auth,
    viewerService,
    uploadService,
    ...overrides,
  };
}

async function createApp(options: Record<string, unknown> = {}) {
  const app = fastify.open();
  await registerGenerateRoutes(app, services(options) as never);
  return app;
}

describe("generation routes", () => {
  it.each([
    { aspectRatio: "1:0" },
    { quality: "hd" },
    { quality: "standard" },
    { quality: "ultra" },
    { apiVersion: "v2" },
    { aspectRatio: "1:0" },
    { ratio: "wide" },
    { customRatio: "16:9" },
    { gifOptions: { frameCount: 6 } },
    { outputFormat: "gif", frameCount: 17 },
    { outputFormat: "png", frameCount: 9 },
    { outputFormat: "png", outputCompression: 50 },
    { outputFormat: "jpg", background: "transparent" },
    { outputFormat: "gif", outputCompression: 50 },
    { outputFormat: "webp", outputCompression: -1 },
    { providerOptions: { openai: [] } },
    { providerOptions: { openai: { unknownOption: true } } },
    { providerOptions: { unknownProvider: {} } },
    {
      outputFormat: "jpg",
      providerOptions: { openai: { background: "transparent" } },
    },
  ])("rejects obsolete or invalid image parameters: %j", async (parameters) => {
    const app = await createApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: { prompt: "A cat", ...parameters },
    });
    expect(response.statusCode).toBe(400);
    expect(generatePreparedImage).not.toHaveBeenCalled();
  });

  it("rejects missing auth and invalid image payloads", async () => {
    const options = services({
      auth: { authenticate: vi.fn(async () => null) },
    });
    const app = await createApp(options);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/agent/generate-image",
          payload: {},
        })
      ).statusCode,
    ).toBe(401);

    options.auth.authenticate.mockResolvedValue(user);
    const invalid = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: { prompt: "" },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it.each([
    { background: "transparent", outputCompression: 0, complexity: "medium" },
  ])(
    "generates and uploads an image with output options %j",
    async (outputOptions) => {
      generatePreparedImage.mockResolvedValue({
        url: "https://source.example/image.png",
        mimeType: "image/png",
        width: 512,
        height: 512,
      });
      downloadImageBuffer.mockResolvedValue(Buffer.from("image"));
      const options = services();
      const app = await createApp(options);
      const response = await app.inject({
        method: "POST",
        url: "/api/agent/generate-image",
        payload: {
          prompt: "sunrise",
          model: "image-model",
          quality: "high",
          resolution: "2k",
          inputImages: ["data:image/png;base64,AQID"],
          outputFormat: "webp",
          ...outputOptions,
        },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        assetId: "asset-1",
        mimeType: "image/png",
      });
      expect(generatePreparedImage).toHaveBeenCalledWith(
        expect.objectContaining({
          providerName: "test-provider",
          params: expect.objectContaining({
            inputImages: ["data:image/png;base64,AQID"],
            outputFormat: "webp",
            background: "transparent",
            outputCompression: 0,
            complexity: "medium",
          }),
        }),
      );
      expect(options.uploadService.uploadFile).toHaveBeenCalled();
    },
  );

  it("passes GIF animation options and stores the result as a GIF asset", async () => {
    generatePreparedImage.mockResolvedValue({
      url: "data:image/gif;base64,R0lGODlhAQABAA==",
      mimeType: "image/gif",
      width: 320,
      height: 240,
    });
    downloadImageBuffer.mockResolvedValue(Buffer.from("gif-bytes"));
    const options = services();
    const app = await createApp(options);
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: {
        prompt: "A looping flower",
        model: "openai/official:gpt-image-2.6-sunburst",
        outputFormat: "gif",
        frameCount: 7,
        frameDurationMs: 25,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ mimeType: "image/gif" });
    expect(generatePreparedImage).toHaveBeenCalledWith(
      expect.objectContaining({
        providerName: "test-provider",
        params: expect.objectContaining({
          outputFormat: "gif",
          frameCount: 7,
          frameDurationMs: 25,
        }),
      }),
    );
    const upload = options.uploadService.uploadFile.mock.calls[0]?.[1] as {
      fileName: string;
      mimeType: string;
    };
    expect(upload.fileName).toMatch(/\.gif$/);
    expect(upload.mimeType).toBe("image/gif");
  });

  it("returns a storage failure without generating the image again", async () => {
    generatePreparedImage.mockResolvedValue({
      url: "https://source.example/image.png",
      mimeType: "image/png",
      width: 512,
      height: 512,
    });
    downloadImageBuffer.mockResolvedValue(Buffer.from("image"));
    const options = services();
    options.uploadService.uploadFile.mockRejectedValueOnce(
      new Error("disk full"),
    );
    const app = await createApp(options);
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: { prompt: "A cat" },
    });
    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({
      error: {
        code: "storage_upload_failed",
        message: "图片存储失败：disk full",
      },
    });
    expect(generatePreparedImage).toHaveBeenCalledTimes(1);
  });

  it("rejects unsafe and malformed reference images before calling providers", async () => {
    const app = await createApp();
    for (const inputImages of [
      ["http://127.0.0.1/private"],
      [42],
      ["data:text/html;base64,AQID"],
      Array(17).fill("data:image/png;base64,AQID"),
    ]) {
      const result = await app.inject({
        method: "POST",
        url: "/api/agent/generate-image",
        payload: { prompt: "edit", inputImages },
      });
      expect(result.statusCode).toBe(400);
      expect(result.json()).toMatchObject({
        error: { code: "invalid_request", message: expect.any(String) },
      });
    }
    expect(generatePreparedImage).not.toHaveBeenCalled();
  });

  it("accepts canvas image references larger than the default request body limit", async () => {
    const app = await createApp();
    const inputImages = [
      `data:image/png;base64,${Buffer.alloc(1024 * 1024, 1).toString("base64")}`,
    ];
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-video",
      payload: { prompt: "animate", inputImages },
    });
    expect(response.statusCode).toBe(503);
  });

  it("maps provider and upstream image failures", async () => {
    generatePreparedImage.mockRejectedValueOnce(
      new Error("No provider registered"),
    );
    const providerApp = await createApp();
    expect(
      (
        await providerApp.inject({
          method: "POST",
          url: "/api/agent/generate-image",
          payload: { prompt: "x" },
        })
      ).statusCode,
    ).toBe(400);

    generatePreparedImage.mockRejectedValueOnce(
      new Error("upstream unavailable"),
    );
    const failed = await providerApp.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: { prompt: "x" },
    });
    expect(failed.statusCode).toBe(502);
  });

  it("returns image validation errors as client errors with their code", async () => {
    generatePreparedImage.mockRejectedValueOnce(
      Object.assign(new Error("GIF output is not supported."), {
        code: "unsupported_format",
      }),
    );
    const app = await createApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: { prompt: "x" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "unsupported_format" },
    });
  });

  it("accepts up to 16 reference images for GPT Image routes and rejects larger requests", async () => {
    const createJob = vi.fn(async () => ({ id: "image-job" }));
    getImageProvider.mockReturnValueOnce({
      createPrediction: vi.fn(),
      getPrediction: vi.fn(),
    });
    const app = await createApp({ jobService: { createJob } });
    const payload = {
      prompt: "A cat",
      model: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst",
      quality: "xhigh",
      inputImages: Array(16).fill("data:image/png;base64,AQID"),
      size: "1600x1200",
    };
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload,
    });
    expect(response.statusCode).toBe(202);
    expect(createJob).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        payload: expect.objectContaining({
          quality: "xhigh",
          input_images: payload.inputImages,
          size: "1600x1200",
        }),
      }),
    );
    const unknownNestedOption = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: {
        prompt: "A cat",
        model: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst",
        providerOptions: { zhenzhen: { size: "1600x1200", unexpected: true } },
      },
    });
    expect(unknownNestedOption.statusCode).toBe(400);
    for (const invalid of [
      {
        ...payload,
        inputImages: [...payload.inputImages, payload.inputImages[0]],
      },
      {
        ...payload,
        model: "custom:gpt-image-2",
        inputImages: Array(17).fill("data:image/png;base64,AQID"),
        quality: "high",
        size: undefined,
      },
    ])
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/agent/generate-image",
            payload: invalid,
          })
        ).statusCode,
      ).toBe(400);
    expect(createJob).toHaveBeenCalledOnce();
  });
  it("handles video route validation and unavailable services", async () => {
    const unauthenticated = services({
      auth: { authenticate: vi.fn(async () => null) },
    });
    const app = await createApp(unauthenticated);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/agent/generate-video",
          payload: {},
        })
      ).statusCode,
    ).toBe(401);

    const noJobApp = await createApp();
    expect(
      (
        await noJobApp.inject({
          method: "POST",
          url: "/api/agent/generate-video",
          payload: { prompt: "x" },
        })
      ).statusCode,
    ).toBe(503);
  });

  it("returns an asynchronous video job immediately and validates before enqueueing", async () => {
    const validateParams = vi.fn();
    getVideoProvider.mockReturnValue({
      createPrediction: vi.fn(),
      validateParams,
    });
    const jobService = {
      createJob: vi.fn(async () => ({ id: "video-job" })),
      getJobAdmin: vi.fn(),
    };
    const app = await createApp({ jobService });
    const payload = {
      prompt: "Animate a cat",
      model: "ZHENZHEN/z-video:zhenzhen-video-g-omni-1.2-flash-lowprice",
      duration: 6,
      resolution: "360p",
      aspectRatio: "16:9",
      inputVideo: "https://cdn/input.mp4",
    };
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-video",
      payload,
    });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ jobId: "video-job" });
    expect(jobService.getJobAdmin).not.toHaveBeenCalled();
    expect(jobService.createJob).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        jobType: "video_generation",
        payload: expect.objectContaining({
          input_video: payload.inputVideo,
          resolution: "360p",
        }),
      }),
    );
    validateParams.mockImplementationOnce(() => {
      throw new Error("Invalid duration");
    });
    const invalid = await app.inject({
      method: "POST",
      url: "/api/agent/generate-video",
      payload,
    });
    expect(invalid.statusCode).toBe(400);
    expect(jobService.createJob).toHaveBeenCalledOnce();
  });
});

describe("generation input boundary", () => {
  it("rejects video references before creating a job", async () => {
    const jobService = { createJob: vi.fn() };
    const app = await createApp({ jobService });
    for (const payload of [
      { inputImages: ["http://127.0.0.1/private"] },
      { inputImages: ["file:///etc/passwd"] },
      { inputImages: ["javascript:alert(1)"] },
      { inputImages: ["data:text/html;base64,AQID"] },
      { inputImages: ["data:image/png;base64,???="] },
      { inputImages: ["data:image/png;base64,AQ="] },
      { inputImages: [42] },
      { inputImages: Array(4).fill("data:image/png;base64,AQID") },
      { keyframes: [{ frame: 0, image: "http://127.0.0.1/private" }] },
      {
        keyframes: [
          { frame: 0, image: "data:image/png;base64,AQID" },
          { frame: 1, image: "data:image/png;base64,AQID" },
          { frame: 2, image: "data:image/png;base64,AQID" },
          { frame: 3, image: "data:image/png;base64,AQID" },
        ],
      },
      {
        inputImages: [
          `data:image/png;base64,${Buffer.alloc(10 * 1024 * 1024 + 1).toString("base64")}`,
        ],
      },
    ]) {
      const response = await app.inject({
        method: "POST",
        url: "/api/agent/generate-video",
        payload: { prompt: "animate", ...payload },
      });
      expect(response.statusCode).toBe(400);
    }
    expect(jobService.createJob).not.toHaveBeenCalled();
  });

  it("accepts the 10MB boundary and passes frames through the existing job contract", async () => {
    vi.useFakeTimers();
    const jobService = {
      createJob: vi.fn(async (_user: unknown, _input: unknown) => ({
        id: "job",
      })),
      getJobAdmin: vi.fn(async () => ({
        status: "succeeded",
        result: {
          signed_url: "https://cdn.example/video.mp4",
          asset_id: "asset",
        },
      })),
    };
    const app = await createApp({ jobService });
    const inputImages = [
      `data:image/avif;base64,${Buffer.alloc(10 * 1024 * 1024).toString("base64")}`,
    ];
    const keyframe = { frame: 1, image: "data:image/jpeg;base64,AQID" };
    const request = app.inject({
      method: "POST",
      url: "/api/agent/generate-video",
      payload: { prompt: "animate", inputImages, keyframes: [keyframe] },
    });
    const responsePromise = request.then((response) => response);
    await vi.waitFor(() => expect(jobService.createJob).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(3000);
    expect((await responsePromise).statusCode).toBe(200);
    expect(jobService.createJob.mock.calls[0]?.[1]).toMatchObject({
      payload: { input_images: [...inputImages, keyframe.image] },
    });
  });

  it("uses a nonempty upload filename for non-Latin prompts", async () => {
    generatePreparedImage.mockResolvedValue({
      url: "https://cdn.example/image.png",
      mimeType: "image/png",
      width: 512,
      height: 512,
    });
    downloadImageBuffer.mockResolvedValue(Buffer.from("image"));
    const options = services();
    const app = await createApp(options);
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: { prompt: "日出🌅", model: "image-model" },
    });
    expect(response.statusCode).toBe(200);
    expect(options.uploadService.uploadFile.mock.calls[0]?.[1]).toMatchObject({
      fileName: expect.stringMatching(/^gen-untitled-/),
    });
  });
});

it.each([200, 3000])(
  "queues async canvas images with canonical %d ms frames without submitting inline",
  async (frameDurationMs) => {
    const createPrediction = vi.fn();
    getImageProvider.mockReturnValueOnce({
      createPrediction,
      getPrediction: vi.fn(),
    });
    const jobService = {
      createJob: vi.fn(async () => ({ id: "image-job-1" })),
    };
    const app = await createApp({ jobService });
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/generate-image",
      payload: {
        prompt: "A red ball bouncing",
        model: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare",
        outputFormat: "gif",
        resolution: "auto",
        quality: "high",
        frameCount: 4,
        frameDurationMs,
      },
    });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ jobId: "image-job-1" });
    expect(jobService.createJob).toHaveBeenCalledWith(
      user,
      expect.objectContaining({
        workspaceId: viewer.workspace.id,
        jobType: "image_generation",
        payload: expect.objectContaining({
          model: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare",
          resolution: "auto",
          quality: "high",
          output_format: "gif",
          frame_count: 4,
          frame_duration_ms: frameDurationMs,
        }),
      }),
    );
    expect(createPrediction).not.toHaveBeenCalled();
    expect(generatePreparedImage).not.toHaveBeenCalled();
  },
);

it("requires the background job service for asynchronous image providers", async () => {
  getImageProvider.mockReturnValueOnce({
    createPrediction: vi.fn(),
    getPrediction: vi.fn(),
  });
  const app = await createApp();
  const response = await app.inject({
    method: "POST",
    url: "/api/agent/generate-image",
    payload: { prompt: "A red ball" },
  });
  expect(response.statusCode).toBe(503);
  expect(generatePreparedImage).not.toHaveBeenCalled();
});
