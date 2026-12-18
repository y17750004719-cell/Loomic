import { describe, expect, it, vi } from "vitest";
import { ZhenzhenVideoProvider } from "../../../addons/zhenzhen/server/video-adapter.js";
import { getZhenzhenVideoModel } from "../../../addons/zhenzhen/server/video-models.js";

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
    ["data:application/pdf;base64,cGRm", "invalid_input"],
    ["data:image/png;base64,not-base64!", "input_fetch_error"],
  ])(
    "rejects invalid inline reference media before upload: %s",
    async (source, code) => {
      const { provider, fetchImpl } = setup("zhenzhen-video-gk-v15");
      await expect(
        provider.createPrediction({
          model: "zhenzhen-video-gk-v15",
          prompt: "A cat",
          inputImages: [source],
        }),
      ).rejects.toMatchObject({ code });
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it.each([
    "minimax-h3-ow-t2v",
    "minimax-h3-ow-i2v",
    "minimax-h3-ow-r2v",
    "minimax-h3-ow-t2v-fast",
    "minimax-h3-ow-i2v-fast",
    "minimax-h3-ow-r2v-fast",
  ])(
    "supports optional reference media and native 768P requests for %s",
    async (model) => {
      const { provider, fetchImpl } = setup(model, [
        Response.json({ id: "text-task" }),
        Response.json({ id: "reference-task" }),
      ]);
      await provider.createPrediction({
        model,
        prompt: "A cat",
        resolution: "720p",
      });
      expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
        model,
        prompt: "A cat",
        seconds: "5",
        metadata: { resolution: "768P" },
      });
      await provider.createPrediction({
        model,
        prompt: "Edit",
        duration: 10,
        resolution: "1080p",
        aspectRatio: "21:9",
        inputImages: Array(9).fill("https://cdn/image.png"),
        inputVideo: "https://cdn/source.mp4",
      });
      expect(JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))).toEqual({
        model,
        prompt: "Edit",
        seconds: "10",
        images: Array(9).fill("https://cdn/image.png"),
        metadata: {
          resolution: "1080P",
          ratio: "21:9",
          video_url: "https://cdn/source.mp4",
        },
      });
    },
  );

  it("maps MiniMax 480P without changing other ZHENZHEN video resolution fields", async () => {
    const { provider, fetchImpl } = setup("minimax-h3-ow-t2v");
    await provider.createPrediction({
      model: "minimax-h3-ow-t2v",
      prompt: "A cat",
      duration: 15,
      resolution: "480p",
    });
    expect(
      JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)),
    ).toMatchObject({ seconds: "15", metadata: { resolution: "480P" } });
    expect(
      getZhenzhenVideoModel("minimax-h3-ow-fl2va-audio-drive-fast"),
    ).toMatchObject({ limits: { allowedResolutions: ["480p", "720p"] } });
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
    ["minimax-h3-ow-i2v-fast", { duration: 6 }],
    ["minimax-h3-ow-t2v", { resolution: "4k" as const }],
    [
      "minimax-h3-ow-t2v",
      { inputImages: Array(10).fill("https://cdn/image.png") },
    ],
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
