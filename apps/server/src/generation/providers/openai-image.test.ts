import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GenerationError } from "../utils.js";
import { OpenAIImageProvider } from "./openai-image.js";

describe("OpenAIImageProvider", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => fetchMock.mockReset());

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
    ["standard", "1024x1024"],
    ["hd", "2048x2048"],
    ["ultra", "2880x2880"],
  ])("maps %s quality to size %s", async (quality, size) => {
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
      quality: quality as "standard" | "hd" | "ultra",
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
