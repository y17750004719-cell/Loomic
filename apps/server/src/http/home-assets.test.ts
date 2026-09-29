import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { registerHomeAssetRoute } from "./home-assets.js";

describe("GET /api/home-assets", () => {
  afterEach(() => vi.restoreAllMocks());

  it("serves an allowed home-seed object through the admin client", async () => {
    const download = vi.fn().mockResolvedValue({
      data: new Blob(["image-bytes"], { type: "image/webp" }),
      error: null,
    });
    const getAdminClient = () =>
      ({ storage: { from: () => ({ download }) } }) as never;
    const app = Fastify();
    registerHomeAssetRoute(app, { getAdminClient });
    await app.ready();

    try {
      const response = await app.inject({
        method: "GET",
        url: "/api/home-assets?path=home-seeds%2Fdiscovery%2Fcover.webp",
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toContain("image/webp");
      expect(response.body).toBe("image-bytes");
      expect(download).toHaveBeenCalledWith("home-seeds/discovery/cover.webp");
    } finally {
      await app.close();
    }
  });

  it("rejects paths outside the home-seeds prefix", async () => {
    const download = vi.fn();
    const getAdminClient = () =>
      ({ storage: { from: () => ({ download }) } }) as never;
    const app = Fastify();
    registerHomeAssetRoute(app, { getAdminClient });
    await app.ready();

    try {
      const response = await app.inject({
        method: "GET",
        url: "/api/home-assets?path=workspace%2Fprivate.png",
      });

      expect(response.statusCode).toBe(404);
      expect(download).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
