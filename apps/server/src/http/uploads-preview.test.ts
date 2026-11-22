import Fastify from "fastify";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { UploadServiceError } from "../features/uploads/upload-service.js";
import { registerUploadRoutes } from "./uploads.js";

it("authorizes previews even on cache hits and keeps original downloads intact", async () => {
  const buffer = await sharp({
    create: { width: 800, height: 400, channels: 4, background: "transparent" },
  })
    .png()
    .toBuffer();
  const large = await sharp({
    create: { width: 2400, height: 1200, channels: 3, background: "white" },
  })
    .jpeg()
    .toBuffer();
  const app = Fastify();
  const getAssetFile = vi.fn(async (user: { id: string }, id: string) => {
    if (user.id !== "owner" || id === "missing")
      throw new UploadServiceError("asset_not_found", "Asset not found", 404);
    return id === "svg"
      ? {
          buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
          mimeType: "image/svg+xml",
        }
      : id === "large"
        ? { buffer: large, mimeType: "image/jpeg" }
        : { buffer, mimeType: "image/png" };
  });
  await registerUploadRoutes(app, {
    auth: {
      authenticate: async ({ headers }) =>
        headers.authorization
          ? {
              id: headers.authorization,
              email: "test@example.com",
              userMetadata: {},
              accessToken: "test",
            }
          : null,
    },
    uploadService: {
      getAssetFile,
      getAssetUrl: vi.fn(),
      uploadFile: vi.fn(),
      deleteAsset: vi.fn(),
    },
    viewerService: { ensureViewer: vi.fn() },
  });
  const url = "/api/uploads/asset/preview?size=256";
  const headers = { authorization: "owner" };
  try {
    const [preview, concurrent] = await Promise.all([
      app.inject({ url, headers }),
      app.inject({ url, headers }),
    ]);
    expect(preview.statusCode).toBe(200);
    expect(preview.headers["content-type"]).toBe("image/webp");
    expect(concurrent.rawPayload.equals(preview.rawPayload)).toBe(true);
    expect(await sharp(preview.rawPayload).metadata()).toMatchObject({
      width: 256,
      height: 128,
      hasAlpha: true,
    });
    const cached = {
      ...headers,
      "if-none-match": String(preview.headers.etag),
    };
    expect((await app.inject({ url, headers: cached })).statusCode).toBe(304);
    expect(
      (
        await app.inject({
          url,
          headers: { ...cached, authorization: "other-user" },
        })
      ).statusCode,
    ).toBe(404);
    expect((await app.inject({ url })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          url: "/api/uploads/missing/preview?size=768",
          headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          url: "/api/uploads/asset/preview?size=1024",
          headers,
        })
      ).statusCode,
    ).toBe(400);
    for (const [assetId, size, width] of [
      ["asset", 768, 768],
      ["asset", 2048, 800],
      ["large", 2048, 2048],
    ] as const) {
      const result = await app.inject({
        url: `/api/uploads/${assetId}/preview?size=${size}`,
        headers,
      });
      expect(result.statusCode).toBe(200);
      expect(result.headers["content-type"]).toBe("image/webp");
      expect(await sharp(result.rawPayload).metadata()).toMatchObject({
        width,
        height: width / 2,
      });
    }
    const head = await app.inject({
      method: "HEAD",
      url: "/api/uploads/large/preview?size=2048",
      headers,
    });
    expect(head.headers["x-image-original-long-edge"]).toBe("2400");
    expect(head.headers["access-control-expose-headers"]).toBe(
      "X-Image-Original-Long-Edge",
    );
    expect(head.rawPayload.length).toBe(0);
    const original = await app.inject({
      url: "/api/uploads/asset/file?download=1",
      headers,
    });
    expect(original.headers["content-disposition"]).toBe(
      'attachment; filename="image.png"',
    );
    expect(original.rawPayload.equals(buffer)).toBe(true);
    const svg = await app.inject({
      url: "/api/uploads/svg/preview?size=768",
      headers,
    });
    expect(svg.headers["content-type"]).toContain("image/svg+xml");
    expect(svg.headers["content-security-policy"]).toContain(
      "default-src 'none'",
    );
  } finally {
    await app.close();
  }
});
