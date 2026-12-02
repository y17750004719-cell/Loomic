import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ZhenzhenImageProvider } from "./zhenzhen-adapter.js";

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
      supportsGifAnimation: true,
      supportsOutputFormat: true,
      optionsProvider: "zhenzhen",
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
    expect(provider.models[0]?.supportsOutputFormat).toBeUndefined();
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
