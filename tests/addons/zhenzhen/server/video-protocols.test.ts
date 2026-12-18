import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  ZhenzhenVideoAdapter,
  type ZhenzhenVideoParams,
} from "../../../../addons/zhenzhen/server/video-adapter.js";
import {
  ZHENZHEN_VIDEO_MODEL_IDS,
  getZhenzhenVideoModel,
} from "../../../../addons/zhenzhen/server/video-models.js";
import { buildVideoRequest } from "../../../../addons/zhenzhen/server/video-request.js";
const image = "https://cdn.example/image.png";
const video = "https://cdn.example/video.mp4";
const audio = "https://cdn.example/audio.wav";
function adapter(fetchImpl: typeof fetch) {
  return new ZhenzhenVideoAdapter(
    "private-key",
    "ZHENZHEN/z-video",
    [],
    fetchImpl,
  );
}
function profile(model: string) {
  const p = getZhenzhenVideoModel(model);
  if (!p) throw new Error(model);
  return p;
}
function native(
  model: string,
  metadata: Record<string, unknown>,
  extra: Partial<ZhenzhenVideoParams> = {},
) {
  return {
    model,
    prompt: "scene",
    providerOptions: { zhenzhen: { metadata } },
    ...extra,
  };
}
function bodyOf(fetchImpl: ReturnType<typeof vi.fn<typeof fetch>>) {
  return JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
}
describe("verified ZHENZHEN protocol families", () => {
  it("freezes unique video IDs and excludes image/audio/text auxiliary APIs", () => {
    expect(new Set(ZHENZHEN_VIDEO_MODEL_IDS).size).toBe(
      ZHENZHEN_VIDEO_MODEL_IDS.length,
    );
    expect(ZHENZHEN_VIDEO_MODEL_IDS).toHaveLength(149);
    const baseline = JSON.parse(
      readFileSync(
        new URL(
          "../../../../addons/zhenzhen/model-baseline.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(ZHENZHEN_VIDEO_MODEL_IDS).toEqual(
      baseline.models.map((model: { id: string }) => model.id),
    );
    expect(
      ZHENZHEN_VIDEO_MODEL_IDS.every((id) => getZhenzhenVideoModel(id)),
    ).toBe(true);
    for (const id of [
      "seedream-v5-pro-t2i",
      "vosr2-image-upscale",
      "kling-lip-sync-tts",
      "kling-elements-advanced",
      "minmax-h3-context-ir-text",
      "kling-future-video",
    ])
      expect(getZhenzhenVideoModel(id)).toBeUndefined();
  });
  it("preserves the complete Seedance 2.5 multi input and explicit zero/false", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ id: "seed-task" }));
    await adapter(fetchImpl).createPrediction(
      native(
        "seedance-2.5-standard-multi",
        { seed: 0, generate_audio: false },
        {
          inputImages: [image],
          inputVideo: video,
          duration: 30,
          resolution: "native1080p",
          aspectRatio: "adaptive",
        },
      ),
    );
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://api.seedance.nz/v1/videos",
    );
    expect(bodyOf(fetchImpl)).toEqual({
      model: "seedance-2.5-standard-multi",
      prompt: "scene",
      seconds: "30",
      metadata: {
        seed: 0,
        generate_audio: false,
        resolution: "native1080p",
        ratio: "adaptive",
        content: [
          { type: "image_url", image_url: { url: image } },
          { type: "video_url", video_url: { url: video } },
        ],
      },
    });
  });
  it("supports 30 references while enforcing the Seedance 2.0/Flash limits", () => {
    expect(() =>
      buildVideoRequest(profile("seedance-2.5-standard-multi"), {
        model: "seedance-2.5-standard-multi",
        prompt: "scene",
        inputImages: Array(30).fill(image),
      }),
    ).not.toThrow();
    for (const id of [
      "seedance-2.0-standard-multi",
      "seedance-2.5-flash-multi",
    ])
      expect(() =>
        buildVideoRequest(profile(id), {
          model: id,
          prompt: "scene",
          inputImages: Array(11).fill(image),
        }),
      ).toThrow();
  });
  it("uses draft_task_id and does not inherit prompt, inputs or duration for finalization", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ id: "final-task" }));
    const instance = adapter(fetchImpl);
    await instance.createPrediction(
      native(
        "seedance-2.5-standard-draft-to-video",
        {
          draft_task_id: "draft-1",
          output_format: "mov",
          return_last_frame: false,
        },
        { prompt: "" },
      ),
    );
    expect(bodyOf(fetchImpl)).toEqual({
      model: "seedance-2.5-standard-draft-to-video",
      metadata: {
        draft_task_id: "draft-1",
        output_format: "mov",
        return_last_frame: false,
      },
    });
    expect(() =>
      instance.validateParams(
        native("seedance-2.5-standard-draft-to-video", {
          draft_task_id: "draft-1",
        }),
      ),
    ).toThrow();
    expect(() =>
      instance.validateParams(
        native(
          "seedance-2.5-standard-draft-to-video",
          { draft_url: video },
          { prompt: "" },
        ),
      ),
    ).toThrow();
  });
  it("forces 480p for Standard drafts and rejects Flash drafts", () => {
    const params = native(
      "seedance-2.5-standard-t2v",
      { draft: true },
      { resolution: "1080p" },
    );
    expect(buildVideoRequest(profile(params.model), params)).toMatchObject({
      metadata: { draft: true, resolution: "480p" },
    });
    expect(() =>
      adapter(vi.fn()).validateParams(
        native("seedance-2.5-flash-t2v", { draft: true }),
      ),
    ).toThrow();
  });
  it.each([
    [
      "zhenzhen-upscaler",
      "/v1/videos",
      {
        content: [{ type: "video_url", video_url: { url: video } }],
        resolution: "1080p",
      },
    ],
    [
      "Topaz-Upscale-LowPirce",
      "/v1/video/generations",
      { video_url: [video], resolution: "1080p", quality: "Max" },
    ],
    ["FlashVSR_video_upscale", "/v1/video/generations", { video_url: [video] }],
    ["vosr2-video-upscale", "/v1/video/generations", { video_url: [video] }],
  ] as const)(
    "submits %s with its own upscale payload and resumes with the same protocol",
    async (model, path, metadata) => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ task_id: "upscale-task" }));
      const created = await adapter(fetchImpl).createPrediction(
        native(model, metadata, { prompt: "" }),
      );
      expect(fetchImpl.mock.calls[0]?.[0]).toBe(
        `https://api.seedance.nz${path}`,
      );
      expect(bodyOf(fetchImpl)).toEqual({ model, metadata });
      const poll = vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          Response.json({ data: { status: "SUCCESS", result_url: video } }),
        );
      expect(await adapter(poll).getPrediction(created.id)).toMatchObject({
        status: "succeeded",
        output: video,
      });
      expect(poll.mock.calls[0]?.[0]).toBe(
        `https://api.seedance.nz${path}/upscale-task`,
      );
    },
  );
  it("submits MiniMax V2 mixed media and recovers an uncertain accepted request", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response("uncertain", {
        status: 504,
        headers: { "X-Task-Id": "v2-task" },
      }),
    );
    const created = await adapter(fetchImpl).createPrediction({
      model: "MiniMax-H3",
      prompt: "",
      duration: 22,
      resolution: "1080P",
      aspectRatio: "16:9",
      providerOptions: {
        zhenzhen: {
          content: [
            { type: "text", text: "scene" },
            {
              type: "image_url",
              image_url: { url: image },
              role: "first_frame",
            },
            {
              type: "audio_url",
              audio_url: { url: audio },
              role: "drive_audio",
            },
          ],
          audio_control: {
            mode: "lock_source",
            denoise_strength: 0,
            add_drive_as_reference: false,
          },
        },
      },
    });
    expect(created.id).toBe("zz:minimax-v2:v2-task");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://api.seedance.nz/v2/video_generation",
    );
    expect(bodyOf(fetchImpl)).toMatchObject({
      model: "MiniMax-H3",
      duration: 22,
      resolution: "1080P",
      audio_control: { denoise_strength: 0, add_drive_as_reference: false },
    });
    const query = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        task: { status: "succeeded", content: { url: video } },
      }),
    );
    expect(await adapter(query).getPrediction(created.id)).toMatchObject({
      output: video,
      status: "succeeded",
    });
    expect(query.mock.calls[0]?.[0]).toBe(
      "https://api.seedance.nz/v2/query/video_generation/v2-task",
    );
  });
  it.each([
    { model: "MiniMax-H3", prompt: "scene", duration: 16 },
    {
      model: "MiniMax-H3",
      prompt: "scene",
      providerOptions: { zhenzhen: { audio_control: { mode: "lock_source" } } },
    },
    native(
      "seedance-2.5-standard-multi",
      { duration: -1, omni_reference_task_type: "edit" },
      { inputImages: [image], aspectRatio: "adaptive" },
    ),
    native(
      "Topaz-Upscale-LowPirce",
      { video_url: [video], quality: "Invalid" },
      { prompt: "" },
    ),
    native("vidu-q4-preview-i2v", {}, { inputImages: [image, image] }),
    native("kling-v4-i2v", {}, { inputImages: [image], aspectRatio: "16:9" }),
  ])(
    "rejects invalid provider fields before any submission: $model",
    async (params) => {
      const fetchImpl = vi.fn<typeof fetch>();
      await expect(
        adapter(fetchImpl).createPrediction(params),
      ).rejects.toMatchObject({ code: "invalid_input" });
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );
  it("maps motion phases, native output and draft metadata without creating a new task", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ data: { status: "rendering" } }))
      .mockResolvedValueOnce(
        Response.json({
          data: {
            status: "succeeded",
            content: { video_url: video, draft_cache: "cache-id" },
          },
        }),
      );
    expect(
      await adapter(fetchImpl).getPrediction("zz:task-video:motion-task"),
    ).toMatchObject({ status: "processing" });
    expect(
      await adapter(fetchImpl).getPrediction("zz:task-video:motion-task"),
    ).toMatchObject({
      status: "succeeded",
      output: video,
      providerMetadata: { taskId: "motion-task", draft_cache: "cache-id" },
    });
    expect(
      fetchImpl.mock.calls.every(
        ([, init]) => !init?.method || init.method === "GET",
      ),
    ).toBe(true);
  });
});

it.each([
  { model: "zhenzhen-video-gk-v15", prompt: "" },
  {
    model: "zhenzhen-video-gk-v15",
    prompt: "scene",
    providerOptions: { zhenzhen: { content: [] } },
  },
  native("zhenzhen-video-g-omni-flash", { video_url: [video, video] }),
  native("zhenzhen-video-g-omni-flash", {
    video_url: video,
    extend_from_task_id: "prior",
  }),
  native("zhenzhen-video-gk-v15", { resolution: "4k" }),
  native("seedance-2.0-standard-t2v", { draft_task_id: "invalid" }),
  native("flux-3-video-t2v", { draft_cache: "invalid" }),
  native(
    "Topaz-Upscale-LowPirce",
    { video_url: [video], ratio: "16:9" },
    { prompt: "" },
  ),
  native(
    "seedance-2.5-standard-draft-to-video",
    { draft_task_id: "draft", resolution: "1080p" },
    { prompt: "" },
  ),
])(
  "rejects contradictory or unsupported fields before paid requests: $model",
  async (params) => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(
      adapter(fetchImpl).createPrediction(params),
    ).rejects.toMatchObject({ code: "invalid_input" });
    expect(fetchImpl).not.toHaveBeenCalled();
  },
);
it("retains canonical MiniMax prompt with native media and rejects ambiguous text", () => {
  const params = {
    model: "MiniMax-H3",
    prompt: "canonical",
    providerOptions: {
      zhenzhen: {
        content: [
          { type: "image_url", image_url: { url: image }, role: "first_frame" },
        ],
      },
    },
  };
  expect(buildVideoRequest(profile(params.model), params)).toMatchObject({
    content: [{ type: "text", text: "canonical" }, { type: "image_url" }],
  });
  expect(() =>
    buildVideoRequest(profile(params.model), {
      ...params,
      providerOptions: {
        zhenzhen: { content: [{ type: "text", text: "native" }] },
      },
    }),
  ).toThrow(/not both/);
});
it.each(ZHENZHEN_VIDEO_MODEL_IDS)(
  "can submit the minimum documented request for %s",
  async (model) => {
    const p = profile(model);
    const rules = p.rules;
    const metadata: Record<string, unknown> = {};
    if (rules?.operation === "finalize")
      metadata[rules.strategy === "flux" ? "draft_cache" : "draft_task_id"] =
        "completed-draft";
    if (model.includes("-audio-drive-")) metadata.audio_url = [audio];
    if (model === "kling-lip-sync-video")
      Object.assign(metadata, {
        sessionId: "session",
        faceId: "face",
        audioId: "audio",
        soundEndTime: 1000,
      });
    const params: ZhenzhenVideoParams = {
      model,
      prompt: rules?.promptRequired === false ? "" : "scene",
      ...(rules?.minImages
        ? { inputImages: Array(rules.minImages).fill(image) }
        : {}),
      ...(rules?.videoRequired ? { inputVideo: video } : {}),
      providerOptions: { zhenzhen: { metadata } },
    };
    if (rules?.strategy === "seedance" && model.endsWith("multi"))
      params.inputImages = [image];
    if (!Object.keys(metadata).length)
      Reflect.deleteProperty(params, "providerOptions");
    if (model.startsWith("hailuo-h3-max"))
      Object.assign(params, {
        duration: 5,
        resolution: p.limits.allowedResolutions[0],
        ...(model.endsWith("t2v") ? { aspectRatio: "16:9" } : {}),
      });
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ id: "task" }));
    await adapter(fetchImpl).createPrediction(params);
    expect(bodyOf(fetchImpl).model).toBe(model);
    expect(fetchImpl).toHaveBeenCalledOnce();
  },
);
