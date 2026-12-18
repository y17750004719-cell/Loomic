import { describe, expect, it, vi } from "vitest";
import { ZhenzhenVideoAdapter } from "../../../../addons/zhenzhen/server/video-adapter.js";
import { getZhenzhenVideoModel } from "../../../../addons/zhenzhen/server/video-models.js";

function createAdapter(fetchImpl: typeof fetch) {
  const model = "zhenzhen-video-gk-v15";
  if (!getZhenzhenVideoModel(model)) throw new Error("Invalid test model");
  return new ZhenzhenVideoAdapter(
    "secret-key",
    "ZHENZHEN/z-video",
    [{ id: `ZHENZHEN/z-video:${model}`, model }],
    fetchImpl,
  );
}

describe("ZHENZHEN video addon", () => {
  it("submits a provider-scoped model using its native protocol fields", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ id: "task-1" }));
    const adapter = createAdapter(fetchImpl);

    await expect(
      adapter.createPrediction({
        model: "ZHENZHEN/z-video:zhenzhen-video-gk-v15",
        prompt: "A cat",
        duration: 6,
        resolution: "720p",
        aspectRatio: "16:9",
      }),
    ).resolves.toEqual({ id: "task-1", status: "starting" });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://api.seedance.nz/v1/videos",
    );
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
      model: "zhenzhen-video-gk-v15",
      prompt: "A cat",
      seconds: "6",
      metadata: { resolution: "720p", ratio: "16:9" },
    });
  });

  it("maps query results and redacts the API key", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        status: "SUCCESS",
        result_url: "https://cdn/video.mp4",
        error: "key secret-key rejected",
      }),
    );
    const adapter = createAdapter(fetchImpl);

    await expect(adapter.getPrediction("task-1")).resolves.toMatchObject({
      id: "task-1",
      status: "succeeded",
      output: "https://cdn/video.mp4",
      error: "key [redacted] rejected",
    });
  });

  it.each([
    ["data:application/pdf;base64,cGRm", "invalid_input"],
    ["data:image/png;base64,not-base64!", "input_fetch_error"],
  ])(
    "rejects invalid inline media before making a request: %s",
    async (source, code) => {
      const fetchImpl = vi.fn<typeof fetch>();
      const adapter = createAdapter(fetchImpl);

      await expect(
        adapter.createPrediction({
          model: "zhenzhen-video-gk-v15",
          prompt: "A cat",
          inputImages: [source],
        }),
      ).rejects.toMatchObject({ code });
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );
});
