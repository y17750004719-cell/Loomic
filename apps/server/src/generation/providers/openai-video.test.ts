import { beforeEach, describe, expect, it, vi } from "vitest";

import { OpenAIVideoProvider } from "./openai-video.js";

describe("OpenAIVideoProvider", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const model = "openai/all:sora-2";
  const job = {
    id: "video_test",
    status: "completed",
    seconds: "4",
    size: "1280x720",
  };
  const createProvider = (options = {}) =>
    new OpenAIVideoProvider(
      "private-video-key",
      "https://api.example.test/v1",
      "openai/all",
      { [model]: "sora-2" },
      {
        fetch: (input, init) =>
          String(input) === "data:,"
            ? Promise.resolve(new Response())
            : fetchMock(input, init),
        pollIntervalMs: 0,
        ...options,
      },
    );
  beforeEach(() => fetchMock.mockReset());

  it("routes, polls and downloads authenticated video content without exposing the key", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ ...job, status: "queued" }))
      .mockResolvedValueOnce(Response.json(job))
      .mockResolvedValueOnce(
        new Response("video-bytes", {
          headers: { "content-type": "video/mp4" },
        }),
      );
    const result = await createProvider().generate({ model, prompt: "A cat" });
    expect(result).toEqual({
      url: `data:video/mp4;base64,${Buffer.from("video-bytes").toString("base64")}`,
      mimeType: "video/mp4",
      width: 1280,
      height: 720,
      durationSeconds: 4,
    });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://api.example.test/v1/videos",
      "https://api.example.test/v1/videos/video_test",
      "https://api.example.test/v1/videos/video_test/content",
    ]);
    const request = fetchMock.mock.calls[0]?.[1];
    expect(new Headers(request?.headers).get("Authorization")).toBe(
      "Bearer private-video-key",
    );
    const body = request?.body as FormData;
    expect(body.get("model")).toBe("sora-2");
    expect(body.get("seconds")).toBe("4");
    expect(body.get("size")).toBe("1280x720");
    expect(JSON.stringify(result)).not.toContain("private-video-key");
  });

  it("separates task submission, retrieval and content download for restart recovery", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ ...job, status: "queued" }))
      .mockResolvedValueOnce(Response.json(job))
      .mockResolvedValueOnce(new Response("bytes"));
    const submitted = await createProvider().createPrediction({
      model,
      prompt: "fixture",
    });
    const restarted = createProvider();
    const result = await restarted.getPrediction(submitted.id);
    expect(result).toMatchObject({ status: "succeeded", output: job.id });
    const response = await restarted.downloadPrediction(
      job.id,
      AbortSignal.timeout(1000),
    );
    expect(await response.text()).toBe("bytes");
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
    ).toHaveLength(1);
  });

  it("passes the configured model and image reference with portrait dimensions", async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ ...job, seconds: "8", size: "720x1280" }),
      )
      .mockResolvedValueOnce(new Response("video"));
    const result = await createProvider().generate({
      model,
      prompt: "A cat",
      aspectRatio: "9:16",
      duration: 8,
      inputImages: ["https://cdn.example.test/image.png"],
    });
    const body = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    expect(body.get("input_reference[image_url]")).toBe(
      "https://cdn.example.test/image.png",
    );
    expect(body.get("size")).toBe("720x1280");
    expect(result).toMatchObject({
      width: 720,
      height: 1280,
      durationSeconds: 8,
    });
  });

  it.each([
    { duration: 5 },
    { aspectRatio: "1:1" },
    { resolution: "1080p" as const },
    { inputVideo: "https://cdn.example.test/source.mp4" },
    { inputImages: ["a", "b"] },
  ])(
    "rejects unsupported input before submitting a paid job: %j",
    async (params) => {
      await expect(
        createProvider().generate({ model, prompt: "A cat", ...params }),
      ).rejects.toMatchObject({ code: "invalid_input" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("rejects unregistered models", async () => {
    await expect(
      createProvider().generate({ model: "unknown", prompt: "A cat" }),
    ).rejects.toMatchObject({ code: "model_not_found" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["failed-job", "http-error"])(
    "redacts secrets from %s failures",
    async (kind) => {
      const message =
        "private-video-key https://api.example.test/private?key=private-video-key";
      fetchMock.mockResolvedValue(
        kind === "failed-job"
          ? Response.json({ ...job, status: "failed", error: { message } })
          : Response.json({ error: { message } }, { status: 401 }),
      );
      const error = await createProvider()
        .generate({ model, prompt: "A cat" })
        .catch((error: Error) => error);
      expect(error).toMatchObject({ code: "api_error" });
      expect(JSON.stringify(error)).not.toContain("private-video-key");
      expect((error as Error).message).not.toContain("private-video-key");
      expect((error as Error).message).not.toContain("https://");
    },
  );

  it("stops polling on the total request deadline", async () => {
    fetchMock.mockResolvedValue(Response.json({ ...job, status: "queued" }));
    await expect(
      createProvider({ timeoutMs: 10, pollIntervalMs: 50 }).generate({
        model,
        prompt: "A cat",
      }),
    ).rejects.toMatchObject({ code: "timeout" });
  });

  it.each([
    { ...job, id: "" },
    { ...job, size: "bad" },
    { ...job, seconds: "0" },
    { ...job, status: "unexpected" },
  ])("rejects malformed upstream video metadata: %j", async (response) => {
    fetchMock.mockResolvedValue(Response.json(response));
    await expect(
      createProvider().generate({ model, prompt: "A cat" }),
    ).rejects.toMatchObject({ code: "api_error" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("rejects an empty video download", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(job))
      .mockResolvedValueOnce(new Response(""));
    await expect(
      createProvider().generate({ model, prompt: "A cat" }),
    ).rejects.toThrow("Video content is empty");
  });
});
