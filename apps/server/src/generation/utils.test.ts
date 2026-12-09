import { afterEach, describe, expect, it, vi } from "vitest";

import { aspectRatioToDimensions, downloadImageBuffer } from "./utils.js";

describe("aspectRatioToDimensions", () => {
  it("keeps high-resolution dimensions within the 8.3 MP limit", () => {
    const { width, height } = aspectRatioToDimensions("16:9", 3840, 8_294_400);

    expect(width * height).toBeLessThanOrEqual(8_294_400);
    expect(width % 64).toBe(0);
    expect(height % 64).toBe(0);
  });

  it.each([
    ["1:1", 2048, 2048, 2048],
    ["16:9", 2048, 2048, 1152],
    ["9:16", 2048, 1152, 2048],
    ["1:1", 4096, 4096, 4096],
    ["16:9", 4096, 4096, 2304],
  ])("preserves %s at base size %i", (ratio, base, width, height) => {
    expect(aspectRatioToDimensions(ratio, base)).toEqual({ width, height });
  });
});

describe("downloadImageBuffer", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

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
    expect(fetchMock).toHaveBeenCalledWith(
      "https://cdn.example/image.png",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("aborts hosted image downloads that exceed 120 seconds", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const download = downloadImageBuffer(
      "https://cdn.example/slow.png",
      "image download failed",
    );
    const rejection = expect(download).rejects.toThrow(
      "image download timed out after 120 seconds",
    );
    await vi.advanceTimersByTimeAsync(119_999);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await rejection;
  });

  it("propagates caller cancellation to an active download", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const download = downloadImageBuffer(
      "https://cdn.example/image.png",
      "image download failed",
      controller.signal,
    );
    const rejection = expect(download).rejects.toThrow("Cancelled by caller");
    controller.abort(new Error("Cancelled by caller"));
    await rejection;
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not start downloading after the caller has cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      downloadImageBuffer(
        "https://cdn.example/image.png",
        "image download failed",
        controller.signal,
      ),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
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
