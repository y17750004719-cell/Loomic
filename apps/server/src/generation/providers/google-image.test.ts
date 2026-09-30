import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GoogleImageProvider } from "./google-image.js";

describe("GoogleImageProvider", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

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
