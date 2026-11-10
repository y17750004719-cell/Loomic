import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GoogleImageProvider } from "./google-image.js";

describe("GoogleImageProvider", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("sends Gemini 3.1 small images and native extreme ratios exactly", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        candidates: [
          {
            content: {
              parts: [
                { inlineData: { mimeType: "image/png", data: "aW1hZ2U=" } },
              ],
            },
          },
        ],
      }),
    );
    const result = await new GoogleImageProvider("key", {
      name: "relay",
      models: [],
      modelMap: { alias: "gemini-3.1-flash-image" },
    }).generate({
      model: "alias",
      prompt: "A banner",
      ratio: "1:8",
      resolution: "0.5k",
    });
    const call = fetchMock.mock.calls[0];
    if (!call) throw new Error("Expected a generation request");
    const [url, init] = call;
    const body = await new Request(url, init).json();
    expect(body).toMatchObject({
      generationConfig: {
        imageConfig: {
          aspectRatio: "1:8",
          imageSize: "512",
        },
      },
    });
    expect(result).toMatchObject({ width: 192, height: 1536 });
  });

  it("does not send imageSize to Gemini 2.5 and rejects incompatible explicit parameters before requesting", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        candidates: [
          {
            content: {
              parts: [
                { inlineData: { mimeType: "image/png", data: "aW1hZ2U=" } },
              ],
            },
          },
        ],
      }),
    );
    const provider = new GoogleImageProvider("key", {
      name: "relay",
      models: [],
      modelMap: { alias: "gemini-2.5-flash-image" },
    });
    await provider.generate({ model: "alias", prompt: "A cat", ratio: "wide" });
    const call = fetchMock.mock.calls[0];
    if (!call) throw new Error("Expected a generation request");
    const [url, init] = call;
    const body = await new Request(url, init).json();
    expect(body).toMatchObject({
      generationConfig: { imageConfig: { aspectRatio: "16:9" } },
    });
    await expect(
      provider.generate({ model: "alias", prompt: "A cat", resolution: "2k" }),
    ).rejects.toThrow("分辨率");
    await expect(
      provider.generate({
        model: "alias",
        prompt: "A cat",
        ratio: "custom",
        customRatio: "9:21",
      }),
    ).rejects.toThrow("不支持比例");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the configured Gemini gateway with the v1beta API version", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { inlineData: { mimeType: "image/png", data: "aW1hZ2U=" } },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const provider = new GoogleImageProvider("gemini-image-key", {
      name: "change2pro/image-gemini",
      baseUrl: "https://api.change2pro.com",
      modelMap: { "change2pro/image-gemini:gemini-image": "gemini-image" },
      models: [],
    });
    const result = await provider.generate({
      model: "change2pro/image-gemini:gemini-image",
      prompt: "A cat",
    });

    expect(result.url).toBe("data:image/png;base64,aW1hZ2U=");
    const request = fetchMock.mock.calls[0]?.[0];
    const requestUrl =
      request instanceof Request ? request.url : String(request ?? "");
    expect(requestUrl).toContain(
      "https://api.change2pro.com/v1beta/models/gemini-image:generateContent",
    );
    expect(requestUrl).not.toContain("generativelanguage.googleapis.com");
  });
});
