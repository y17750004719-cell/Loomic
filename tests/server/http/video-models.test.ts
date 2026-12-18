import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearProviders,
  registerVideoProvider,
} from "../../../apps/server/src/generation/providers/registry.js";
import type { VideoProvider } from "../../../apps/server/src/generation/types.js";
import { registerVideoModelRoutes } from "../../../apps/server/src/http/video-models.js";

describe("video model routes", () => {
  afterEach(() => clearProviders());

  it("passes provider-owned details through without changing the public shape", async () => {
    const routeModel = {
      id: "ZHENZHEN/z-video:zhenzhen-video-gk-v15",
      model: "zhenzhen-video-gk-v15",
      displayName: "GK v15",
      description: "ZHENZHEN video model",
      providerId: "ZHENZHEN",
      connectionId: "z-video",
      protocol: "openai-video",
    };
    const details = {
      id: "zhenzhen-video-gk-v15",
      capabilities: { textToVideo: true, imageToVideo: true },
      limits: { maxDuration: 30, maxInputImages: 7 },
    };
    const provider: VideoProvider = {
      name: "ZHENZHEN/z-video",
      models: [routeModel],
      getModelDetails: () => details,
      generate: async () => ({
        url: "https://cdn/video.mp4",
        mimeType: "video/mp4",
        width: 1280,
        height: 720,
        durationSeconds: 6,
      }),
    };
    registerVideoProvider(provider);

    const app = Fastify();
    await registerVideoModelRoutes(app);
    const response = await app.inject({
      method: "GET",
      url: "/api/video-models",
    });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      models: [
        {
          ...routeModel,
          provider: "ZHENZHEN/z-video",
          ...details,
          id: routeModel.id,
        },
      ],
    });
  });
});
