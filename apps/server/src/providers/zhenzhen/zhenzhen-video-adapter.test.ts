import { describe, expect, it, vi } from "vitest";
import { ZhenzhenVideoProvider } from "./zhenzhen-video-adapter.js";
import { getZhenzhenVideoModel } from "./zhenzhen-video-models.js";

function setup(
  model: string,
  responses: Response[] = [Response.json({ id: "task-1" })],
) {
  const profile = getZhenzhenVideoModel(model);
  if (!profile) throw new Error("Invalid test model");
  const fetchImpl = vi.fn<typeof fetch>();
  for (const response of responses) fetchImpl.mockResolvedValueOnce(response);
  return {
    fetchImpl,
    provider: new ZhenzhenVideoProvider("secret-key", {
      name: "ZHENZHEN/z-video",
      models: [{ ...profile, id: `ZHENZHEN/z-video:${model}` }],
      fetch: fetchImpl,
    }),
  };
}

describe("ZHENZHEN video", () => {
  it.each([
    [
      "zhenzhen-video-gk-v15",
      { seconds: "6", metadata: { resolution: "720p", ratio: "16:9" } },
    ],
    [
      "zhenzhen-video-v31-fast",
      { seconds: "8", metadata: { resolution: "720p", ratio: "16:9" } },
    ],
    [
      "zhenzhen-video-g-omni-flash",
      { metadata: { resolution: "720p", ratio: "16:9" } },
    ],
    [
      "zhenzhen-video-g-omni-flash-lowprice",
      { seconds: "6", resolution: "720p", aspect_ratio: "16:9" },
    ],
    [
      "kling-v4-flash",
      { seconds: "5", resolution: "720p", aspect_ratio: "16:9" },
    ],
  ])("builds documented fields for %s", async (model, expected) => {
    const { provider, fetchImpl } = setup(model);
    await expect(
      provider.createPrediction({
        model: `ZHENZHEN/z-video:${model}`,
        prompt: "A cat",
        resolution: "720p",
        aspectRatio: "16:9",
      }),
    ).resolves.toMatchObject({ id: "task-1", status: "starting" });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://api.seedance.nz/v1/videos",
    );
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
      model,
      prompt: "A cat",
      ...expected,
    });
  });

  it("uploads images and video data, and omits seconds for lowprice reference-video tasks", async () => {
    const model = "zhenzhen-video-g-omni-flash-lowprice";
    const { provider, fetchImpl } = setup(model, [
      Response.json({ url: "https://cdn/image.png" }),
      Response.json({ url: "https://cdn/input.mp4" }),
      Response.json({ id: "task-1" }),
    ]);
    await provider.createPrediction({
      model,
      prompt: "Edit",
      inputImages: ["data:image/png;base64,aW1hZ2U="],
      inputVideo: "data:video/mp4;base64,dmlkZW8=",
      duration: 6,
    });
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBeInstanceOf(FormData);
    expect(fetchImpl.mock.calls[1]?.[1]?.body).toBeInstanceOf(FormData);
    const request = JSON.parse(String(fetchImpl.mock.calls[2]?.[1]?.body));
    expect(request).toEqual({
      model,
      prompt: "Edit",
      images: ["https://cdn/image.png"],
      metadata: { video_url: "https://cdn/input.mp4" },
    });
  });

  it.each([
    ["zhenzhen-video-gk-v15", { duration: 5 }],
    [
      "zhenzhen-video-v31-quality",
      { inputImages: Array(3).fill("https://cdn/image.png") },
    ],
    ["zhenzhen-video-v31-lite", { inputImages: ["https://cdn/image.png"] }],
    [
      "zhenzhen-video-g-omni-flash-lowprice",
      { inputImages: Array(2).fill("https://cdn/image.png") },
    ],
    ["zhenzhen-video-gk-v15", { inputVideo: "https://cdn/input.mp4" }],
  ])("validates model-specific constraints for %s", async (model, params) => {
    const { provider, fetchImpl } = setup(model);
    await expect(
      provider.createPrediction({ model, prompt: "Test", ...params }),
    ).rejects.toMatchObject({ code: "invalid_input" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reads OpenAI Video and wrapped task records, retryable errors, and redacted vendor failures", async () => {
    const { provider } = setup("zhenzhen-video-gk-v15", [
      Response.json({ status: "in_progress", progress: 30 }),
      Response.json({
        status: "completed",
        metadata: { url: "https://cdn/video.mp4" },
      }),
      Response.json({
        data: { status: "SUCCESS", result_url: "https://cdn/video.mp4" },
      }),
      new Response("busy", { status: 503 }),
      Response.json({
        status: "failed",
        error: { code: "bad_request", message: "bad secret-key" },
      }),
    ]);
    await expect(provider.getPrediction("task-1")).resolves.toMatchObject({
      status: "processing",
      progress: 30,
    });
    await expect(provider.getPrediction("task-1")).resolves.toMatchObject({
      status: "succeeded",
      output: "https://cdn/video.mp4",
    });
    await expect(provider.getPrediction("task-1")).resolves.toMatchObject({
      status: "succeeded",
      output: "https://cdn/video.mp4",
    });
    await expect(provider.getPrediction("task-1")).rejects.toMatchObject({
      code: "provider_query_unavailable",
    });
    await expect(provider.getPrediction("task-1")).resolves.toMatchObject({
      status: "failed",
      error: "bad [redacted]",
    });
  });
});
