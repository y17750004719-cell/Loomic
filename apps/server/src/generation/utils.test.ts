import { afterEach, describe, expect, it, vi } from "vitest";

import { aspectRatioToDimensions, downloadImageBuffer } from "./utils.js";

describe("aspectRatioToDimensions", () => {
  it("keeps high-resolution dimensions within the 8.3 MP limit", () => {
    const { width, height } = aspectRatioToDimensions("16:9", 3840);

    expect(width * height).toBeLessThanOrEqual(8_294_400);
    expect(width % 64).toBe(0);
    expect(height % 64).toBe(0);
  });
});

describe("downloadImageBuffer", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("decodes provider base64 data URLs without making a network request", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const buffer = await downloadImageBuffer(
      "data:image/png;base64,aW1hZ2U=",
      "image download failed",
    );

    expect(buffer.toString()).toBe("image");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("downloads hosted image URLs", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("image bytes", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const buffer = await downloadImageBuffer(
      "https://cdn.example/image.png",
      "image download failed",
    );

    expect(buffer.toString()).toBe("image bytes");
    expect(fetchMock).toHaveBeenCalledWith("https://cdn.example/image.png");
  });

  it("rejects malformed data URLs", async () => {
    await expect(
      downloadImageBuffer(
        "data:image/png;base64,not base64",
        "image download failed",
      ),
    ).rejects.toThrow("generated image data is invalid");
  });
});
