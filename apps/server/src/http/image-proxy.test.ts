import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { registerImageProxyRoute } from "./image-proxy.js";

describe("GET /api/proxy-image", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function createApp(
    options?: Parameters<typeof registerImageProxyRoute>[1],
  ) {
    const app = Fastify();
    registerImageProxyRoute(app, options);
    await app.ready();
    return app;
  }

  it("proxies an allowed provider image URL", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(Buffer.from("png-bytes"), {
        status: 200,
        headers: { "content-type": "image/png" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const app = await createApp();

    try {
      const response = await app.inject({
        method: "GET",
        url: `/api/proxy-image?url=${encodeURIComponent(
          "https://replicate.delivery/generated.png",
        )}`,
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toContain("image/png");
      expect(response.body).toBe("png-bytes");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it.each([
    "https://evil.example/image.png",
    "http://127.0.0.1:54321/storage/v1/object/sign/a?token=test",
    "https://replicate.delivery.evil.example/a",
  ])("rejects %s without fetching", async (url) => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const app = await createApp();

    try {
      const response = await app.inject({
        method: "GET",
        url: `/api/proxy-image?url=${encodeURIComponent(url)}`,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ error: "Domain not allowed" });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it.each([
    [401, "Image URL authorization expired"],
    [404, "Image was not found at the source URL"],
  ])("maps an upstream HTTP %s response", async (status, message) => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status })),
    );
    const app = await createApp();

    try {
      const response = await app.inject({
        method: "GET",
        url: `/api/proxy-image?url=${encodeURIComponent(
          "https://replicate.delivery/generated.png",
        )}`,
      });

      expect(response.statusCode).toBe(status);
      expect(response.json()).toEqual({ error: message });
    } finally {
      await app.close();
    }
  });

  it.each([
    [new DOMException("fixture", "TimeoutError"), 504],
    [new TypeError("redirect disallowed"), 502],
  ])("fails closed for %s", async (error, statusCode) => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(error);
    vi.stubGlobal("fetch", fetchMock);
    const app = await createApp();
    try {
      const url = "https://replicate.delivery/generated.png";
      const result = await app.inject(
        `/api/proxy-image?url=${encodeURIComponent(url)}`,
      );
      expect(result.statusCode).toBe(statusCode);
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(url, {
        redirect: "error",
        signal: expect.any(AbortSignal),
      });
    } finally {
      await app.close();
    }
  });

  it.each([true, false])(
    "cancels oversized responses (declared length: %s)",
    async (declared) => {
      const cancel = vi.fn();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(12));
          controller.enqueue(new Uint8Array(8));
        },
        cancel,
      });
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(stream, {
            headers: declared ? { "content-length": "20" } : {},
          }),
        ),
      );
      const app = await createApp({ maxBytes: 16 });
      try {
        const result = await app.inject(
          "/api/proxy-image?url=https://replicate.delivery/generated.png",
        );
        expect(result.statusCode).toBe(413);
        expect(cancel).toHaveBeenCalledTimes(1);
      } finally {
        await app.close();
      }
    },
  );
});
