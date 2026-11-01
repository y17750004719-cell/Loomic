import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GenerationError } from "../utils.js";
import { OpenAIImageProvider } from "./openai-image.js";

describe("OpenAIImageProvider", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => fetchMock.mockReset());

  it("never retries a failed generation inside the SDK", async () => {
    fetchMock.mockImplementation(async () =>
      Response.json(
        {
          error: { message: "provider unavailable" },
        },
        { status: 500 },
      ),
    );
    await expect(
      new OpenAIImageProvider("key", "https://example.test/v1", {
        fetch: fetchMock,
      }).generate({ model: "gpt-image-2", prompt: "A cat" }),
    ).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["auto", "low", "medium", "high"] as const)(
    "sends %s quality without changing the 1K size",
    async (quality) => {
      fetchMock.mockResolvedValue(
        Response.json({ data: [{ url: "https://cdn.example/image.png" }] }),
      );
      await new OpenAIImageProvider("key", "https://example.test/v1", {
        fetch: fetchMock,
      }).generate({
        model: "gpt-image-2",
        prompt: "A cat",
        ratio: "wide",
        resolution: "1k",
        quality,
      });
      expect(
        JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)),
      ).toMatchObject({ size: "1280x720", quality });
    },
  );

  it("sends automatic size to the provider", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ data: [{ url: "https://cdn.example/image.png" }] }),
    );
    await new OpenAIImageProvider("key", "https://example.test/v1", {
      fetch: fetchMock,
    }).generate({
      model: "gpt-image-2",
      prompt: "A cat",
      resolution: "auto",
      quality: "low",
    });
    expect(
      JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)),
    ).toMatchObject({ size: "auto", quality: "low" });
  });

  it("passes independent quality and resolution through the edit route", async () => {
    let fields: FormData | undefined;
    fetchMock.mockImplementation(async (url, init) => {
      if (!url || String(url).startsWith("data:")) return new Response("");
      fields = await new Request(url, init).formData();
      return Response.json({ data: [{ b64_json: "aW1hZ2U=" }] });
    });
    await new OpenAIImageProvider("key", "https://example.test/v1", {
      fetch: fetchMock,
    }).generate({
      model: "gpt-image-2",
      prompt: "A cat",
      resolution: "1k",
      quality: "high",
      inputImages: ["data:image/png;base64,aW1hZ2U="],
    });
    expect(fields?.get("size")).toBe("1024x1024");
    expect(fields?.get("quality")).toBe("high");
  });

  it("calls the configured /v1 image route and accepts a hosted URL", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ data: [{ url: "https://cdn.example/image.png" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const provider = new OpenAIImageProvider(
      "image-key",
      "https://api.change2pro.com/v1",
      { fetch: fetchMock },
    );
    const result = await provider.generate({
      model: "gpt-image-2",
      prompt: "A cat",
    });

    expect(result.url).toBe("https://cdn.example/image.png");
    expect(result).toMatchObject({ width: 2048, height: 2048 });
    expect(
      JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)),
    ).toMatchObject({ size: "2048x2048" });
    const request = fetchMock.mock.calls[0]?.[0];
    const requestUrl =
      request instanceof Request ? request.url : String(request);
    expect(requestUrl).toBe("https://api.change2pro.com/v1/images/generations");
  });

  it("converts b64_json responses to a data URL", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: [{ b64_json: "aW1hZ2U=" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const provider = new OpenAIImageProvider(
      "image-key",
      "https://api.change2pro.com/v1",
      { fetch: fetchMock },
    );
    const result = await provider.generate({
      model: "gpt-image-2",
      prompt: "A cat",
    });

    expect(result.url).toBe("data:image/png;base64,aW1hZ2U=");
    expect(result.mimeType).toBe("image/png");
  });

  it.each([
    ["1k", "1024x1024"],
    ["2k", "2048x2048"],
    ["4k", "2880x2880"],
  ])("maps %s resolution to size %s", async (resolution, size) => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ data: [{ url: "https://cdn.example/image.png" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const provider = new OpenAIImageProvider(
      "image-key",
      "https://api.change2pro.com/v1",
      { fetch: fetchMock },
    );
    await provider.generate({
      model: "gpt-image-2",
      prompt: "A cat",
      resolution: resolution as "1k" | "2k" | "4k",
    });

    const body = fetchMock.mock.calls[0]?.[1]?.body;
    expect(JSON.parse(String(body))).toMatchObject({ size });
  });

  it("returns a redacted diagnostic for upstream auth errors", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "invalid key" } }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );

    const provider = new OpenAIImageProvider(
      "super-secret-image-key",
      "https://api.change2pro.com/v1",
      { fetch: fetchMock },
    );

    await expect(
      provider.generate({ model: "gpt-image-2", prompt: "A cat" }),
    ).rejects.toMatchObject({
      code: "api_error",
      message: "OpenAI image API rejected the credentials (HTTP 401).",
    } satisfies Partial<GenerationError>);
  });
});
