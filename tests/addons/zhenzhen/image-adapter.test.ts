import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL,
  ZHENZHEN_NB3_LAYER_MODEL,
  getZhenzhenImageCapabilities,
  resolveZhenzhenImageOptions,
} from "../../../addons/zhenzhen/image-options.js";
import type { ImageGenerateParams } from "../../../addons/zhenzhen/image-types.js";
import { ZhenzhenImageProvider } from "../../../addons/zhenzhen/server/image-adapter.js";

describe("ZHENZHEN layer decomposition", () => {
  const model = ZHENZHEN_NB3_LAYER_MODEL;
  const id = `ZHENZHEN/z-image:${model}`;
  const background = "https://fixture.test/background.png";
  const foreground = "https://fixture.test/foreground.png";

  function fixture() {
    const fetchFixture = vi.fn<typeof fetch>();
    const provider = new ZhenzhenImageProvider("fixture", {
      name: "ZHENZHEN/z-image",
      models: [model, ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL].map((native) => ({
        id: `ZHENZHEN/z-image:${native}`,
        model: native,
        displayName: native,
        description: "",
      })),
      fetch: fetchFixture,
    });
    return { provider, fetchFixture };
  }

  it("advertises the dedicated mode and does not allow 8K or ordinary generation", async () => {
    const { provider, fetchFixture } = fixture();
    const { imageCapabilities } = getZhenzhenImageCapabilities(id);
    expect(imageCapabilities).toMatchObject({
      layerDecomposition: "dedicated-model",
      inputModes: [],
      outputFormats: ["png"],
      resolutions: ["1k", "2k", "4k"],
      defaultResolution: "2k",
      providerAspectRatio: "aspect-ratio-auto",
      maxInputImages: 1,
      maxOutputs: 1,
      qualities: [],
    });
    expect(imageCapabilities.aspectRatios).toHaveLength(14);
    expect(() =>
      resolveZhenzhenImageOptions({ model: id, resolution: "8k" }),
    ).toThrow(/supports resolutions/);
    await expect(
      provider.createPrediction({ model: id, prompt: "Split" }),
    ).rejects.toMatchObject({ code: "unsupported_option" });
    expect(fetchFixture).not.toHaveBeenCalled();
  });

  it("uploads one image and submits only the dedicated request fields", async () => {
    const { provider, fetchFixture } = fixture();
    fetchFixture
      .mockResolvedValueOnce(Response.json({ url: background }))
      .mockResolvedValueOnce(Response.json({ task_id: "layer-task" }))
      .mockResolvedValueOnce(Response.json({ id: "second-task" }));
    await expect(
      provider.createLayerDecompositionPrediction({
        model: id,
        image: "data:image/png;base64,ZmFrZQ==",
        prompt: "  保留人物  ",
      }),
    ).resolves.toEqual({ id: "layer-task", status: "starting" });
    const [upload, submission] = fetchFixture.mock.calls;
    expect(upload?.[0]).toBe("https://api.seedance.nz/v1/files/upload");
    expect((upload?.[1]?.body as FormData).get("file")).toBeInstanceOf(Blob);
    expect(submission?.[0]).toBe(
      "https://api.seedance.nz/v1/image/generations",
    );
    const body = {
      model,
      images: [background],
      n: 1,
      metadata: { num_layers: 4, resolution: "2K", aspect_ratio: "auto" },
    };
    expect(JSON.parse(String(submission?.[1]?.body))).toEqual({
      ...body,
      prompt: "保留人物",
    });
    await provider.createLayerDecompositionPrediction({
      model: id,
      image: background,
      prompt: "   ",
    });
    expect(JSON.parse(String(fetchFixture.mock.lastCall?.[1]?.body))).toEqual(
      body,
    );
  });

  it("rejects an invalid model, image, and prompt before submitting", async () => {
    const { provider, fetchFixture } = fixture();
    for (const image of [
      "",
      "not a URL",
      "http://fixture.test/image.png",
      "data:video/mp4;base64,YQ==",
    ])
      await expect(
        provider.createLayerDecompositionPrediction({ model: id, image }),
      ).rejects.toMatchObject({ code: "invalid_input" });
    await expect(
      provider.createLayerDecompositionPrediction({
        model: id,
        image: background,
        prompt: "图".repeat(10001),
      }),
    ).rejects.toMatchObject({ code: "invalid_input" });
    await expect(
      provider.createLayerDecompositionPrediction({
        model: "zhenzhen-image-nb-3",
        image: background,
      }),
    ).rejects.toMatchObject({ code: "unsupported_option" });
    expect(fetchFixture).not.toHaveBeenCalled();
  });

  it("sends all advanced fields and omits num_layers for descriptions alone", async () => {
    const { provider, fetchFixture } = fixture();
    const layers = ["图".repeat(500), "人物", "道具"];
    const padded = layers.map((layer) => `  ${layer}\t `);
    const note = "图".repeat(10_000);
    fetchFixture
      .mockResolvedValueOnce(Response.json({ id: "standard" }))
      .mockResolvedValueOnce(Response.json({ id: "lowprice" }));
    await provider.createLayerDecompositionPrediction({
      model: id,
      image: background,
      prompt: note,
      numLayers: 3,
      layers: padded,
      resolution: "4k",
      aspectRatio: "21:9",
      seed: 0,
    });
    const base = { images: [background], n: 1 };
    expect(JSON.parse(String(fetchFixture.mock.calls[0]?.[1]?.body))).toEqual({
      ...base,
      model,
      prompt: note,
      seed: 0,
      metadata: {
        layers,
        num_layers: 3,
        resolution: "4K",
        aspect_ratio: "21:9",
      },
    });
    await provider.createLayerDecompositionPrediction({
      model: ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL,
      image: background,
      layers: padded,
    });
    expect(JSON.parse(String(fetchFixture.mock.calls[1]?.[1]?.body))).toEqual({
      ...base,
      model: ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL,
      metadata: { layers, resolution: "2K", aspect_ratio: "auto" },
    });
  });

  it.each([
    { resolution: "8k" },
    { aspectRatio: "9:21" },
    { numLayers: 2 },
    { numLayers: 3.5 },
    { layers: ["甲", "乙"] },
    { layers: [" \t", "乙", "丙"] },
    { layers: [` ${"图".repeat(501)} `, "乙", "丙"] },
    { numLayers: 4, layers: ["甲", "乙", "丙"] },
    { seed: 0.5 },
  ])("rejects invalid layer options %j before fetching", async (options) => {
    const { provider, fetchFixture } = fixture();
    await expect(
      provider.createLayerDecompositionPrediction({
        model: id,
        image: background,
        ...options,
      }),
    ).rejects.toMatchObject({ code: "invalid_input" });
    expect(fetchFixture).not.toHaveBeenCalled();
  });

  it("validates layer options during preparation before uploading", async () => {
    const { provider, fetchFixture } = fixture();
    const prepare = provider.prepareLayerDecompositionPrediction;
    if (!prepare) throw new Error("layer preparation is unavailable");
    await expect(
      prepare.call(provider, {
        model: id,
        image: "data:image/png;base64,ZmFrZQ==",
        numLayers: 2,
      }),
    ).rejects.toMatchObject({ code: "invalid_input" });
    expect(fetchFixture).not.toHaveBeenCalled();
  });

  it("rejects even seed zero on the low-price model before fetching", async () => {
    const { provider, fetchFixture } = fixture();
    await expect(
      provider.createLayerDecompositionPrediction({
        model: ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL,
        image: background,
        seed: 0,
      }),
    ).rejects.toMatchObject({ code: "unsupported_option" });
    expect(fetchFixture).not.toHaveBeenCalled();
  });

  it("prefers structured layers, orders by zindex, and deduplicates URLs", async () => {
    const { provider, fetchFixture } = fixture();
    fetchFixture.mockResolvedValue(
      Response.json({
        data: {
          status: "SUCCESS",
          data: {
            content: {
              image_url: "https://fixture.test/unused.png",
              image_urls: ["https://fixture.test/also-unused.png"],
              layers: [
                { url: foreground, zindex: 5 },
                { url: background, zindex: 0 },
                { url: foreground, zindex: 2 },
                { url: "file:///invalid", zindex: 1 },
                { url: " ", zindex: 4 },
              ],
            },
          },
        },
      }),
    );
    await expect(
      provider.getLayerDecompositionPrediction("a/b"),
    ).resolves.toMatchObject({
      id: "a/b",
      status: "succeeded",
      layers: [
        { url: background, zIndex: 0, name: "背景层" },
        { url: foreground, zIndex: 2 },
      ],
    });
    expect(fetchFixture.mock.lastCall?.[0]).toBe(
      "https://api.seedance.nz/v1/image/generations/a%2Fb",
    );
  });

  it.each([undefined, null])(
    "reads legacy content.image_urls when content.layers is %s",
    async (layers) => {
      const { provider, fetchFixture } = fixture();
      fetchFixture.mockResolvedValue(
        Response.json({
          data: {
            status: "SUCCESS",
            content: {
              layers,
              image_url: background,
              image_urls: [background, foreground, foreground],
            },
          },
        }),
      );
      await expect(
        provider.getLayerDecompositionPrediction("legacy"),
      ).resolves.toMatchObject({
        layers: [
          { url: background, zIndex: 0, name: "背景层" },
          { url: foreground, zIndex: 1 },
        ],
      });
    },
  );

  it.each([
    { image_url: background, image_urls: [background] },
    { layers: [], image_urls: [background, foreground] },
    {
      layers: [{ url: background, zindex: 0 }],
      image_urls: [background, foreground],
    },
    {
      image_urls: Array.from(
        { length: 51 },
        (_, i) => `https://fixture.test/${i}.png`,
      ),
    },
  ])("rejects invalid layer sets", async (content) => {
    const { provider, fetchFixture } = fixture();
    fetchFixture.mockResolvedValue(
      Response.json({ data: { status: "SUCCESS", content } }),
    );
    await expect(
      provider.getLayerDecompositionPrediction("incomplete"),
    ).rejects.toMatchObject({ code: "invalid_output" });
  });

  it.each([
    [200, new DOMException("timed out", "TimeoutError")],
    [503, new TypeError("connection reset")],
  ])("retries body read failures after HTTP %s", async (status, error) => {
    const { provider, fetchFixture } = fixture();
    fetchFixture.mockResolvedValue(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(error);
          },
        }),
        { status },
      ),
    );
    await expect(
      provider.getLayerDecompositionPrediction("task"),
    ).rejects.toMatchObject({
      code: "provider_query_network_error",
      message: expect.stringContaining(error.message),
    });
  });

  it.each([
    [401, "provider_query_failed"],
    [429, "provider_query_unavailable"],
    [503, "provider_query_unavailable"],
  ])(
    "keeps the provider error classification for HTTP %s",
    async (status, code) => {
      const { provider, fetchFixture } = fixture();
      fetchFixture.mockResolvedValue(
        new Response("provider error", { status }),
      );
      await expect(
        provider.getLayerDecompositionPrediction("task"),
      ).rejects.toMatchObject({
        code,
        message: expect.stringContaining(`HTTP ${status}): provider error`),
      });
    },
  );

  it("propagates cancellation to the GET request", async () => {
    const { provider, fetchFixture } = fixture();
    const controller = new AbortController();
    fetchFixture.mockImplementation(async (_url, options) => {
      expect(options?.signal).not.toBe(controller.signal);
      controller.abort(new Error("user canceled"));
      options?.signal?.throwIfAborted();
      throw new Error("query was not aborted");
    });
    await expect(
      provider.getLayerDecompositionPrediction("task", controller.signal),
    ).rejects.toBe(controller.signal.reason);
  });
});

describe("ZHENZHEN Nano Banana 3", () => {
  const standard = "zhenzhen-image-nb-3";
  const lowprice = "zhenzhen-image-nb-3-lowprice";
  const reference = "https://fixture.test/reference.png";

  it.each([
    [standard, standard],
    [lowprice, lowprice],
    [standard, ZHENZHEN_NB3_LAYER_MODEL],
    [lowprice, ZHENZHEN_NB3_LAYER_MODEL],
  ])("submits and queries native %s via %s", async (model, routeModel) => {
    const fetchFixture = vi
      .fn<typeof fetch>()
      .mockImplementation(async (_url, init) =>
        init?.method === "POST"
          ? Response.json({ task_id: "nb3-task" })
          : Response.json({
              data: { status: "SUCCESS", result_url: reference },
            }),
      );
    const id = `ZHENZHEN/z-image:${routeModel}`;
    const provider = new ZhenzhenImageProvider("fixture", {
      name: "ZHENZHEN/z-image",
      models: [{ id, model, displayName: model, description: "" }],
      fetch: fetchFixture,
    });
    const params = { model: id, prompt: "Draw" };
    await expect(provider.createPrediction(params)).resolves.toEqual({
      id: "nb3-task",
      status: "starting",
    });
    expect(JSON.parse(String(fetchFixture.mock.calls[0]?.[1]?.body))).toEqual({
      model,
      prompt: "Draw",
      n: 1,
      aspect_ratio: "1:1",
      resolution: "1K",
    });
    for (const ratio of ["1:8", "8:1"]) {
      await provider.createPrediction({
        ...params,
        aspectRatio: ratio,
        resolution: "8k",
        inputImages: [reference],
      });
      expect(fetchFixture.mock.lastCall?.[0]).toBe(
        "https://api.seedance.nz/v1/image/generations",
      );
      expect(JSON.parse(String(fetchFixture.mock.lastCall?.[1]?.body))).toEqual(
        {
          model,
          prompt: "Draw",
          n: 1,
          images: [reference],
          aspect_ratio: ratio,
          resolution: "8K",
        },
      );
    }
    await expect(provider.getPrediction("nb3-task")).resolves.toEqual({
      id: "nb3-task",
      status: "succeeded",
      output: reference,
    });
    expect(fetchFixture.mock.lastCall?.[0]).toBe(
      "https://api.seedance.nz/v1/image/generations/nb3-task",
    );
  });

  it("keeps the cancellation signal out of the strict request body and aborts the submission", async () => {
    const controller = new AbortController();
    const fetchFixture = vi.fn<typeof fetch>(async (_url, init) => {
      await new Promise<void>((resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(init.signal?.reason),
          { once: true },
        );
      });
      return Response.json({ task_id: "unreachable" });
    });
    const provider = new ZhenzhenImageProvider("fixture", {
      name: "ZHENZHEN/z-image",
      models: [
        {
          id: `ZHENZHEN/z-image:${standard}`,
          model: standard,
          displayName: standard,
          description: "",
        },
      ],
      fetch: fetchFixture,
    });
    const pending = provider.createPrediction({
      model: `ZHENZHEN/z-image:${standard}`,
      prompt: "Draw",
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(fetchFixture).toHaveBeenCalledOnce());
    expect(
      JSON.parse(String(fetchFixture.mock.calls[0]?.[1]?.body)),
    ).not.toHaveProperty("signal");
    controller.abort(new Error("canceled"));
    await expect(pending).rejects.toThrow("canceled");
    expect(fetchFixture).toHaveBeenCalledOnce();
  });

  it("allows provider framing only for the lowprice variant", async () => {
    const fetchFixture = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ id: "auto-task" }));
    const provider = new ZhenzhenImageProvider("fixture", {
      name: "ZHENZHEN/z-image",
      models: [],
      fetch: fetchFixture,
    });
    const params = { prompt: "Draw", aspectRatioMode: "provider" as const };
    await expect(
      provider.createPrediction({ ...params, model: standard }),
    ).rejects.toMatchObject({ code: "unsupported_option" });
    expect(fetchFixture).not.toHaveBeenCalled();
    await provider.createPrediction({
      ...params,
      model: lowprice,
      resolution: "8k",
      inputImages: [reference],
    });
    expect(JSON.parse(String(fetchFixture.mock.lastCall?.[1]?.body))).toEqual({
      model: lowprice,
      prompt: "Draw",
      n: 1,
      images: [reference],
      aspect_ratio: "auto",
      resolution: "8K",
    });
  });

  it.each([
    [standard, 10000],
    [lowprice, 5000],
  ] as const)("validates %s before submitting", (model, maxPromptLength) => {
    const provider = new ZhenzhenImageProvider("fixture", {
      name: "ZHENZHEN/z-image",
      models: [],
      fetch: vi.fn<typeof fetch>(),
    });
    const params = { model, prompt: "Draw" };
    expect(() =>
      provider.validateParams({
        model,
        prompt: "图".repeat(maxPromptLength),
        inputImages: Array(14).fill(reference),
      }),
    ).not.toThrow();
    for (const prompt of [
      "",
      " ".repeat(3),
      "图".repeat(maxPromptLength + 1),
    ]) {
      expect(() => provider.validateParams({ model, prompt })).toThrow(
        `1–${maxPromptLength} characters`,
      );
    }
    const invalidOptions = [
      { size: "1024x1024" },
      { quality: "high" },
      { outputFormat: "png" as const },
      { output_format: "png" },
      { background: "auto" as const },
      { seed: 0 },
      { negative_prompt: "text" },
      { metadata: { seed: 0 } },
      { metadata: { negative_prompt: "" } },
      { resolution: "auto" },
      { aspectRatio: "2:1" },
      { aspectRatio: "auto" },
      { n: 2 },
      { inputImages: Array(15).fill(reference) },
    ];
    for (const options of invalidOptions)
      expect(() =>
        provider.validateParams({ ...params, ...options }),
      ).toThrow();
  });

  it.each([1, 8])(
    "rejects a lowprice reference 10 MiB plus %i bytes before upload",
    async (extra) => {
      const fetchFixture = vi.fn<typeof fetch>();
      const provider = new ZhenzhenImageProvider("fixture", {
        name: "ZHENZHEN/z-image",
        models: [],
        fetch: fetchFixture,
      });
      const encoded = Buffer.alloc(10 * 1024 * 1024 + extra).toString("base64");
      await expect(
        provider.createPrediction({
          model: lowprice,
          prompt: "Edit",
          inputImages: [`data:image/png;base64,${encoded}`],
        }),
      ).rejects.toMatchObject({
        code: "invalid_input",
        message: "ZHENZHEN reference media must not exceed 10MB.",
      });
      expect(fetchFixture).not.toHaveBeenCalled();
    },
  );
});

describe("ZHENZHEN existing image requests", () => {
  it.each([
    ["zhenzhen-image-nb-2.1", { size: "16:9", metadata: { resolution: "1k" } }],
    [
      "zhenzhen-image-nb-2.1-lowprice",
      { size: "16:9", metadata: { resolution: "1k" } },
    ],
    ["zhenzhen-image-nb-2", { size: "16:9", metadata: { resolution: "1k" } }],
    [
      "zhenzhen-image-nb-flash",
      { size: "16:9", metadata: { resolution: "1k" } },
    ],
    ["zhenzhen-image-g-v2.6-flare", { size: "1280x720", quality: "high" }],
    ["dola-seedream-5.5-t2i", { size: "1280x720", quality: "high" }],
    [
      "dola-seedream-5.5-i2i",
      {
        size: "1280x720",
        quality: "high",
        images: ["https://fixture.test/reference.png"],
      },
    ],
  ] as const)(
    "keeps %s request shape and rejects 8K",
    async (model, options) => {
      const fetchFixture = vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json({ task_id: "old-task" }));
      const provider = new ZhenzhenImageProvider("fixture", {
        name: "ZHENZHEN/z-image",
        models: [],
        fetch: fetchFixture,
      });
      const params = {
        model,
        prompt: "Draw",
        aspectRatio: "16:9",
        resolution: "1k",
        ...("images" in options ? { inputImages: [...options.images] } : {}),
      };
      await expect(
        provider.createPrediction({ ...params, resolution: "8k" }),
      ).rejects.toThrow(/supports resolutions/);
      expect(fetchFixture).not.toHaveBeenCalled();
      await provider.createPrediction(params);
      expect(JSON.parse(String(fetchFixture.mock.lastCall?.[1]?.body))).toEqual(
        {
          model,
          prompt: "Draw",
          n: 1,
          ...options,
        },
      );
    },
  );

  it("keeps the exact pixel limit for GPT Image 2.6", () => {
    const provider = new ZhenzhenImageProvider("fixture", {
      name: "ZHENZHEN/z-image",
      models: [],
    });
    const params = { model: "zhenzhen-image-g-v2.6-flare", prompt: "Draw" };
    expect(() =>
      provider.validateParams({ ...params, size: "4096x1024" }),
    ).toThrow(/3840px/);
    expect(() =>
      provider.validateParams({ ...params, size: "3840x1024" }),
    ).not.toThrow();
    expect(() =>
      provider.validateParams({
        ...params,
        size: "3840x1024",
        resolution: "8k",
      }),
    ).toThrow(/supports resolutions/);
  });
});

describe("ZHENZHEN region editing", () => {
  it.each<[string, Partial<ImageGenerateParams>, string]>([
    ["zhenzhen-image-nb-2.1", {}, "unsupported_option"],
    ["zhenzhen-image-g-v2.6-lowprice", {}, "unsupported_option"],
    ["zhenzhen-image-g-v2.5-flare", {}, "unsupported_option"],
    [
      "zhenzhen-image-g-v2.6-flare",
      { outputFormat: "gif" },
      "unsupported_format",
    ],
    [
      "zhenzhen-image-g-v2.6-flare",
      { outputFormat: "svg" },
      "unsupported_format",
    ],
    ["zhenzhen-image-g-v2.6-flare", { inputImages: [] }, "invalid_input"],
  ])(
    "rejects invalid edit mask requests for %s with %j",
    async (
      model,
      { inputImages = ["https://fixture.test/original.png"], ...options },
      code,
    ) => {
      const fetchFixture = vi.fn<typeof fetch>();
      const provider = new ZhenzhenImageProvider("fixture", {
        name: "ZHENZHEN/z-image",
        models: [],
        fetch: fetchFixture,
      });
      const params = {
        model,
        prompt: "Edit",
        ...(inputImages.length ? { inputImages } : {}),
        editMask: Buffer.from("mask"),
        ...options,
      };
      const error = {
        code,
        ...(options.outputFormat
          ? { message: "ZHENZHEN mask editing requires static images." }
          : {}),
      };
      expect(() => provider.validateParams(params)).toThrowError(
        expect.objectContaining(error),
      );
      await expect(provider.createPrediction(params)).rejects.toMatchObject(
        error,
      );
      expect(fetchFixture).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["zhenzhen-image-nb-2.1", "4k"],
    ["zhenzhen-image-nb-flash", "1k"],
  ])(
    "uploads the original and marked images for %s",
    async (model, resolution) => {
      const uploaded: string[] = [];
      const fetchFixture = vi
        .fn<typeof fetch>()
        .mockImplementation(async (url, init) => {
          const path = new URL(String(url)).pathname;
          if (path.endsWith("/files/upload")) {
            const file = (init?.body as FormData).get("file");
            if (!(file instanceof Blob))
              throw new Error("Missing image upload");
            const label = await file.text();
            uploaded.push(label);
            return Response.json({ url: `https://fixture.test/${label}.png` });
          }
          expect(path).toMatch(/\/image\/generations$/);
          expect(JSON.parse(String(init?.body))).toEqual({
            model,
            prompt: "Expand",
            n: 1,
            images: [
              "https://fixture.test/original.png",
              "https://fixture.test/marked.png",
            ],
            size: "16:9",
            metadata: { resolution },
          });
          return Response.json({ task_id: "expand-task" });
        });
      const id = `ZHENZHEN/z-image:${model}`;
      const provider = new ZhenzhenImageProvider("fixture", {
        name: "ZHENZHEN/z-image",
        models: [{ id, model, displayName: model, description: "" }],
        fetch: fetchFixture,
      });
      await expect(
        provider.createPrediction({
          model: id,
          prompt: "Expand",
          inputImages: [
            "data:image/png;base64,b3JpZ2luYWw=",
            "data:image/png;base64,bWFya2Vk",
          ],
          aspectRatio: "16:9",
          resolution,
        }),
      ).resolves.toEqual({ id: "expand-task", status: "starting" });
      expect(uploaded.toSorted()).toEqual(["marked", "original"]);
      expect(fetchFixture).toHaveBeenCalledTimes(3);
    },
  );

  it.each([
    ["flare", 2, 1, "32x16"],
    ["sunburst", 2, 1, "32x16"],
    ["flare", 4096, 8, "auto"],
  ])(
    "uses a transparent PNG mask for GPT Image 2.6 %s at %i×%i (size %s)",
    async (variant, width, height, size) => {
      const selection = Buffer.alloc(width * height);
      selection[1] = 1;
      const model = `zhenzhen-image-g-v2.6-${variant}`;
      const fetchFixture = vi
        .fn<typeof fetch>()
        .mockImplementation(async (url, init) => {
          if (String(url).endsWith("/files/upload")) {
            const file = (init?.body as FormData).get("file");
            if (!(file instanceof Blob)) throw new Error("Missing mask upload");
            expect(file.type).toBe("image/png");
            const { data, info } = await sharp(
              Buffer.from(await file.arrayBuffer()),
            )
              .raw()
              .toBuffer({ resolveWithObject: true });
            expect(info).toMatchObject({ width, height, channels: 4 });
            expect([...data.subarray(0, 8)]).toEqual([
              255, 255, 255, 255, 255, 255, 255, 0,
            ]);
            return Response.json({ url: "https://fixture.test/mask.png" });
          }
          expect(JSON.parse(String(init?.body))).toMatchObject({
            images: ["https://fixture.test/original.png"],
            mask_url: "https://fixture.test/mask.png",
            output_format: "png",
            size,
          });
          return Response.json({ task_id: "mask-task" });
        });
      const provider = new ZhenzhenImageProvider("fixture", {
        name: "ZHENZHEN/z-image",
        models: [],
        fetch: fetchFixture,
      });
      const pixels = Buffer.alloc(width * height * 4, 255);
      pixels[7] = 0;
      const editMask = await sharp(pixels, {
        raw: { width, height, channels: 4 },
      })
        .png()
        .toBuffer();
      const validate = vi.spyOn(provider, "validateParams");
      const params: ImageGenerateParams = {
        model,
        prompt: "Erase",
        inputImages: ["https://fixture.test/original.png"],
        ...(size === "auto" ? { resolution: "auto" } : { size }),
        editMask,
      };
      await expect(provider.createPrediction(params)).resolves.toEqual({
        id: "mask-task",
        status: "starting",
      });
      expect(validate).toHaveBeenCalledExactlyOnceWith(params);
      expect(params).not.toHaveProperty("outputFormat");
      expect(fetchFixture).toHaveBeenCalledTimes(2);
    },
  );
});

const MODEL = "zhenzhen-image-g-v2.6-sunburst";
const KEY = "private-zhenzhen-key";
function fixture(model = MODEL) {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url) =>
      Response.json(
        String(url).endsWith("/files/upload")
          ? { url: "https://cdn.test/uploaded.png" }
          : { task_id: "task-1", status: "queued" },
      ),
    );
  const id = `ZHENZHEN/z-image:${model}`;
  const provider = new ZhenzhenImageProvider(KEY, {
    name: "ZHENZHEN/z-image",
    models: [{ id, model, displayName: model, description: "test" }],
    fetch: fetchImpl,
  });
  return {
    fetchImpl,
    provider,
    params: {
      model: id,
      prompt: "A red ball bouncing",
      resolution: "auto" as const,
      ...(model.startsWith("zhenzhen-image-nb-")
        ? {}
        : { quality: "high" as const }),
    },
  };
}
function body(fetchImpl: ReturnType<typeof fixture>["fetchImpl"]) {
  return JSON.parse(
    fetchImpl.mock.calls.find((call) =>
      String(call[0]).endsWith("/image/generations"),
    )?.[1]?.body as string,
  );
}

describe("ZHENZHEN asynchronous images", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(["flare", "sunburst"])(
    "uploads an aligned PNG mask and submits it separately for %s",
    async (variant) => {
      const model = `zhenzhen-image-g-v2.6-${variant}`;
      const { fetchImpl, provider, params } = fixture(model);
      const source = await sharp({
        create: { width: 2, height: 1, channels: 3, background: "red" },
      })
        .png()
        .toBuffer();
      const uploaded: Buffer[] = [];
      fetchImpl.mockImplementation(async (url, options) => {
        if (!String(url).endsWith("/files/upload"))
          return Response.json({ task_id: "task-1", status: "queued" });
        const file = (options?.body as FormData).get("file") as File;
        expect(file.type).toBe("image/png");
        uploaded.push(Buffer.from(await file.arrayBuffer()));
        return Response.json({
          url: `https://cdn.test/${uploaded.length}.png`,
        });
      });
      const original = `data:image/png;base64,${source.toString("base64")}`;
      const maskPixels = Buffer.from([255, 255, 255, 0, 255, 255, 255, 255]);
      await expect(
        provider.createPrediction({
          ...params,
          inputImages: [original],
          editMask: await sharp(maskPixels, {
            raw: { width: 2, height: 1, channels: 4 },
          })
            .png()
            .toBuffer(),
        }),
      ).resolves.toEqual({ id: "task-1", status: "starting" });
      expect(uploaded).toHaveLength(2);
      expect(uploaded[0]).toEqual(source);
      const { data, info } = await sharp(uploaded[1])
        .extractChannel("alpha")
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect(info).toMatchObject({ width: 2, height: 1 });
      expect([...data]).toEqual([0, 255]);
      expect(body(fetchImpl)).toMatchObject({
        model,
        images: ["https://cdn.test/1.png"],
        mask_url: "https://cdn.test/2.png",
      });
      expect(body(fetchImpl)).not.toHaveProperty("markup_url");
    },
  );

  it("preserves routed model IDs and submits once to the singular image endpoint", async () => {
    const { fetchImpl, provider, params } = fixture();
    expect(provider.models[0]).toMatchObject({
      id: params.model,
      imageCapabilities: {
        outputFormats: expect.arrayContaining(["gif"]),
        gif: expect.any(Object),
      },
      protocol: "openai-image",
    });
    await expect(
      provider.createPrediction({ ...params, outputFormat: "gif" }),
    ).resolves.toEqual({ id: "task-1", status: "starting" });
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      "https://api.seedance.nz/v1/image/generations",
      expect.objectContaining({
        method: "POST",
        headers: {
          Authorization: `Bearer ${KEY}`,
          "Content-Type": "application/json",
        },
        redirect: "error",
      }),
    );
    expect(body(fetchImpl)).toEqual({
      model: MODEL,
      prompt: params.prompt,
      size: "auto",
      quality: "high",
      n: 1,
      output_format: "gif",
      frame_count: 9,
      frame_duration_ms: 200,
    });
  });

  it("submits all 16 references and preserves native pixels and maximum quality", async () => {
    const { fetchImpl, provider, params } = fixture();
    const images = Array.from(
      { length: 16 },
      (_, index) => `https://cdn.test/${index}.png`,
    );
    await provider.createPrediction({
      ...params,
      quality: "max",
      inputImages: images,
      size: "1600x1200",
    });
    expect(body(fetchImpl)).toMatchObject({
      size: "1600x1200",
      quality: "max",
      images,
    });
    expect(body(fetchImpl)).not.toHaveProperty("resolution");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
  it("validates GIF sheet size even when native pixels override resolution=auto", async () => {
    const { fetchImpl, provider, params } = fixture();
    await provider.createPrediction({
      ...params,
      outputFormat: "gif",
      size: "512x512",
      frameCount: 4,
    });
    expect(body(fetchImpl)).toMatchObject({ size: "512x512", frame_count: 4 });
    fetchImpl.mockClear();
    await expect(
      provider.createPrediction({
        ...params,
        outputFormat: "gif",
        size: "1024x1024",
        frameCount: 8,
      }),
    ).rejects.toMatchObject({ code: "invalid_gif_size" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("passes explicit GIF timing and valid dimensions without changing the model alias", async () => {
    const { fetchImpl, provider, params } = fixture();
    await provider.createPrediction({
      ...params,
      outputFormat: "gif",
      resolution: "1k",
      aspectRatio: "16:9",
      frameCount: 9,
      frameDurationMs: 300,
    });
    expect(body(fetchImpl)).toMatchObject({
      model: MODEL,
      size: "1280x720",
      frame_count: 9,
      frame_duration_ms: 300,
    });
  });

  it("sends static output options and ordered references as JSON", async () => {
    const { fetchImpl, provider, params } = fixture();
    await provider.createPrediction({
      ...params,
      resolution: "2k",
      outputFormat: "jpg",
      inputImages: [
        "data:image/png;base64,aW1hZ2U=",
        "https://cdn.test/ref.png",
      ],
      outputCompression: 80,
      background: "opaque",
    });
    expect(body(fetchImpl)).toMatchObject({
      size: "2048x2048",
      output_format: "jpeg",
      output_compression: 80,
      background: "opaque",
      images: ["https://cdn.test/uploaded.png", "https://cdn.test/ref.png"],
    });
    expect(body(fetchImpl)).not.toHaveProperty("frame_count");
    const upload = fetchImpl.mock.calls[0];
    expect(upload?.[0]).toBe("https://api.seedance.nz/v1/files/upload");
    const form = upload?.[1]?.body as FormData;
    const file = form.get("file") as File;
    expect(file.type).toBe("image/png");
    expect(Buffer.from(await file.arrayBuffer())).toEqual(Buffer.from("image"));
  });

  it.each(["xhigh", "max"])(
    "sends ZHENZHEN %s quality, complexity and moderation without OpenAI restrictions",
    async (quality) => {
      const { fetchImpl, provider, params } = fixture();
      await provider.createPrediction({
        ...params,
        quality,
        complexity: "medium",
        moderation: "auto",
      });
      expect(body(fetchImpl)).toMatchObject({
        quality,
        complexity: "medium",
        moderation: "auto",
      });
      expect(body(fetchImpl)).not.toHaveProperty("providerOptions");
    },
  );

  it("keeps the documented GIF timing and fixed sheet rules local to ZHENZHEN", async () => {
    const { fetchImpl, provider, params } = fixture();
    await provider.createPrediction({
      ...params,
      outputFormat: "gif",
      frameCount: 4,
      frameDurationMs: 3000,
    });
    expect(body(fetchImpl)).toMatchObject({
      frame_count: 4,
      frame_duration_ms: 3000,
    });
    fetchImpl.mockClear();
    await expect(
      provider.createPrediction({
        ...params,
        resolution: "1k",
        outputFormat: "gif",
        frameCount: 2,
      }),
    ).rejects.toMatchObject({ code: "invalid_gif_size" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects exact pixels for Lowprice GIF even with auto resolution", async () => {
    const { fetchImpl, provider, params } = fixture(
      "zhenzhen-image-g-v2.6-lowprice",
    );
    await expect(
      provider.createPrediction({
        ...params,
        resolution: "auto",
        outputFormat: "gif",
        size: "512x512",
      }),
    ).rejects.toMatchObject({ code: "invalid_gif_size" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects model-specific options on other ZHENZHEN model families", async () => {
    const { fetchImpl, provider, params } = fixture(
      "zhenzhen-image-g-v2.6-lowprice",
    );
    await expect(
      provider.createPrediction({
        ...params,
        complexity: "low",
      }),
    ).rejects.toMatchObject({ code: "unsupported_option" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    "zhenzhen-image-nb-2.1",
    "zhenzhen-image-nb-2.1-lowprice",
    "zhenzhen-image-nb-pro-lowprice",
  ])("maps %s to ratio and metadata without GPT fields", async (model) => {
    const { fetchImpl, provider, params } = fixture(model);
    expect(provider.models[0]?.imageCapabilities?.outputFormats).toEqual([]);
    await provider.createPrediction({
      ...params,
      aspectRatio: "16:9",
      resolution: "4k",
      inputImages: ["https://cdn.test/ref.png"],
    });
    expect(body(fetchImpl)).toEqual({
      model,
      prompt: params.prompt,
      n: 1,
      size: "16:9",
      metadata: { resolution: "4k" },
      images: ["https://cdn.test/ref.png"],
    });
  });

  it("uses ratio/resolution for Lowprice static output and auto for GIF", async () => {
    const { fetchImpl, provider, params } = fixture(
      "zhenzhen-image-g-v2.6-lowprice",
    );
    await provider.createPrediction({
      ...params,
      resolution: "2k",
      aspectRatio: "16:9",
      outputFormat: "png",
    });
    expect(body(fetchImpl)).toMatchObject({
      size: "16:9",
      resolution: "2k",
      output_format: "png",
    });
    fetchImpl.mockClear();
    await provider.createPrediction({ ...params, outputFormat: "gif" });
    expect(body(fetchImpl)).toMatchObject({
      size: "auto",
      output_format: "gif",
    });
    expect(body(fetchImpl)).not.toHaveProperty("resolution");
  });

  it("rejects GIF/reference conflicts and impossible sizes before paid submission", async () => {
    const { fetchImpl, provider, params } = fixture();
    await expect(
      provider.createPrediction({
        ...params,
        outputFormat: "gif",
        inputImages: ["https://cdn.test/ref.png"],
      }),
    ).rejects.toMatchObject({ code: "unsupported_format" });
    await expect(
      provider.createPrediction({
        ...params,
        outputFormat: "gif",
        resolution: "2k",
      }),
    ).rejects.toMatchObject({ code: "invalid_gif_size" });
    expect(fetchImpl).not.toHaveBeenCalled();
    const lowprice = fixture("zhenzhen-image-g-v2.6-lowprice");
    await expect(
      lowprice.provider.createPrediction({
        ...lowprice.params,
        resolution: "1k",
        outputFormat: "gif",
      }),
    ).rejects.toMatchObject({ code: "invalid_gif_size" });
    expect(lowprice.fetchImpl).not.toHaveBeenCalled();
  });

  it("does not send unsupported Nano Banana output options", async () => {
    const { fetchImpl, provider, params } = fixture("zhenzhen-image-nb-2.1");
    await expect(
      provider.createPrediction({ ...params, outputFormat: "png" }),
    ).rejects.toMatchObject({ code: "unsupported_format" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("stops when a reference upload fails without submitting a paid task", async () => {
    const { fetchImpl, provider, params } = fixture();
    fetchImpl.mockResolvedValueOnce(
      new Response("upload rejected", { status: 400 }),
    );
    await expect(
      provider.createPrediction({
        ...params,
        inputImages: ["data:image/png;base64,aW1hZ2U="],
      }),
    ).rejects.toMatchObject({
      code: "input_fetch_error",
      message: "ZHENZHEN API error (HTTP 400): upload rejected",
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://api.seedance.nz/v1/files/upload",
    );
  });

  it.each([
    ["NOT_START", "starting"],
    ["SUBMITTED", "starting"],
    ["IN_PROGRESS", "processing"],
    ["SUCCESS", "succeeded"],
    ["FAILURE", "failed"],
    ["success", "succeeded"],
    ["failed", "failed"],
  ])(
    "maps status %s and preserves the supplier result/error",
    async (status, expected) => {
      const { fetchImpl, provider } = fixture();
      fetchImpl.mockResolvedValueOnce(
        Response.json({
          code: "success",
          data: {
            status,
            result_url: "https://cdn.test/original.gif",
            fail_reason: "provider reason",
          },
        }),
      );
      await expect(provider.getPrediction("task/a?b")).resolves.toEqual({
        id: "task/a?b",
        status: expected,
        output: "https://cdn.test/original.gif",
        error: "provider reason",
      });
      expect(fetchImpl).toHaveBeenCalledWith(
        "https://api.seedance.nz/v1/image/generations/task%2Fa%3Fb",
        expect.objectContaining({ redirect: "error" }),
      );
    },
  );

  it.each([
    [429, "provider_query_unavailable"],
    [502, "provider_query_unavailable"],
    [401, "provider_query_failed"],
    [404, "provider_query_failed"],
  ])("classifies HTTP %s query failures", async (status, code) => {
    const { fetchImpl, provider } = fixture();
    fetchImpl.mockResolvedValueOnce(new Response(`error ${KEY}`, { status }));
    await expect(provider.getPrediction("task-1")).rejects.toMatchObject({
      code,
      message: `ZHENZHEN API error (HTTP ${status}): error [redacted]`,
    });
  });

  it("retries only queries through the worker, never a failed submission", async () => {
    const { fetchImpl, provider, params } = fixture();
    fetchImpl.mockRejectedValueOnce(new Error("ECONNRESET"));
    await expect(provider.createPrediction(params)).rejects.toThrow(
      "ECONNRESET",
    );
    expect(fetchImpl).toHaveBeenCalledOnce();
    fetchImpl.mockRejectedValueOnce(new Error("ECONNRESET"));
    await expect(provider.getPrediction("task-1")).rejects.toMatchObject({
      code: "provider_query_network_error",
    });
  });

  it.each([{ data: { status: "UNKNOWN" } }, { data: null }])(
    "rejects malformed task responses instead of polling indefinitely",
    async (data) => {
      const { fetchImpl, provider } = fixture();
      fetchImpl.mockResolvedValueOnce(Response.json(data));
      await expect(provider.getPrediction("task-1")).rejects.toMatchObject({
        code: "provider_query_failed",
      });
    },
  );

  it("requires a task ID and a persistent background job", async () => {
    const { fetchImpl, provider, params } = fixture();
    fetchImpl.mockResolvedValueOnce(Response.json({ status: "queued" }));
    await expect(provider.createPrediction(params)).rejects.toMatchObject({
      code: "provider_submit_failed",
    });
    await expect(provider.generate(params)).rejects.toMatchObject({
      code: "sync_not_supported",
    });
  });
});

it("prepares ZHENZHEN image references before the paid prediction call", async () => {
  const reference = "https://fixture.test/reference.png";
  const model = "zhenzhen-image-nb-3";
  const id = `ZHENZHEN/z-image:${model}`;
  const fetchFixture = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ url: reference }))
    .mockResolvedValueOnce(Response.json({ task_id: "prepared-task" }));
  const provider = new ZhenzhenImageProvider("fixture", {
    name: "ZHENZHEN/z-image",
    models: [{ id, model, displayName: model, description: "" }],
    fetch: fetchFixture,
  });
  const params: ImageGenerateParams = {
    model: id,
    prompt: "make an image",
    inputImages: ["data:image/png;base64,ZmFrZQ=="],
  };
  const prepared = await provider.preparePrediction(params);
  expect(fetchFixture).toHaveBeenCalledTimes(1);
  expect(prepared.inputImages).toEqual([reference]);
  await provider.createPrediction(prepared);
  expect(fetchFixture).toHaveBeenCalledTimes(2);
  expect(fetchFixture.mock.calls[0]?.[0]).toBe(
    "https://api.seedance.nz/v1/files/upload",
  );
  expect(fetchFixture.mock.calls[1]?.[0]).toBe(
    "https://api.seedance.nz/v1/image/generations",
  );
});

it("prepares ZHENZHEN layer references before the paid prediction call", async () => {
  const reference = "https://fixture.test/background.png";
  const model = ZHENZHEN_NB3_LAYER_MODEL;
  const id = `ZHENZHEN/z-image:${model}`;
  const fetchFixture = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ url: reference }))
    .mockResolvedValueOnce(Response.json({ task_id: "prepared-layer-task" }));
  const provider = new ZhenzhenImageProvider("fixture", {
    name: "ZHENZHEN/z-image",
    models: [{ id, model, displayName: model, description: "" }],
    fetch: fetchFixture,
  });
  const prepare = provider.prepareLayerDecompositionPrediction;
  if (!prepare) throw new Error("layer preparation is unavailable");
  const prepared = await prepare.call(provider, {
    model: id,
    image: "data:image/png;base64,ZmFrZQ==",
  });
  expect(fetchFixture).toHaveBeenCalledTimes(1);
  expect(prepared.image).toBe(reference);
  await provider.createLayerDecompositionPrediction(prepared);
  expect(fetchFixture).toHaveBeenCalledTimes(2);
  expect(fetchFixture.mock.calls[0]?.[0]).toBe(
    "https://api.seedance.nz/v1/files/upload",
  );
  expect(fetchFixture.mock.calls[1]?.[0]).toBe(
    "https://api.seedance.nz/v1/image/generations",
  );
});

it.each(["prepare", "create"] as const)(
  "validates layer parameters before upload in the %s path",
  async (phase) => {
    const model = ZHENZHEN_NB3_LAYER_MODEL;
    const id = `ZHENZHEN/z-image:${model}`;
    const fetchFixture = vi.fn<typeof fetch>();
    const provider = new ZhenzhenImageProvider("fixture", {
      name: "ZHENZHEN/z-image",
      models: [{ id, model, displayName: model, description: "" }],
      fetch: fetchFixture,
    });
    const params = {
      model: id,
      image: "data:image/png;base64,ZmFrZQ==",
      numLayers: 2,
    };
    if (phase === "prepare") {
      const prepare = provider.prepareLayerDecompositionPrediction;
      if (!prepare) throw new Error("layer preparation is unavailable");
      await expect(prepare.call(provider, params)).rejects.toMatchObject({
        code: "invalid_input",
      });
    } else {
      await expect(
        provider.createLayerDecompositionPrediction(params),
      ).rejects.toMatchObject({ code: "invalid_input" });
    }
    expect(fetchFixture).not.toHaveBeenCalled();
  },
);
