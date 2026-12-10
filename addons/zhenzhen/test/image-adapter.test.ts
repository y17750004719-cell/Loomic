import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import {
  ZHENZHEN_NB3_LAYER_LOWPRICE_MODEL,
  ZHENZHEN_NB3_LAYER_MODEL,
  getZhenzhenImageCapabilities,
  resolveZhenzhenImageOptions,
} from "../image-options.js";
import type { ImageGenerateParams } from "../image-types.js";
import { ZhenzhenImageProvider } from "../server/image-adapter.js";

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
