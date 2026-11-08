import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { type ProviderCapability, loadServerEnv } from "../config/env.js";
import { registerAllProviders } from "../generation/providers/register-all.js";
import { clearProviders } from "../generation/providers/registry.js";
import { registerImageModelRoutes } from "./image-models.js";
import { registerModelRoutes } from "./models.js";
import { registerVideoModelRoutes } from "./video-models.js";

async function getModels(source: NodeJS.ProcessEnv) {
  const app = Fastify();
  await registerModelRoutes(app, loadServerEnv({}, source));
  try {
    const response = await app.inject({ method: "GET", url: "/api/models" });
    return response.json<{ models: Array<Record<string, unknown>> }>().models;
  } finally {
    await app.close();
  }
}

describe("GET /api/models", () => {
  afterEach(clearProviders);

  it("exposes standard image formats separately from 2.6-only options", async () => {
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "relay",
              connectionId: "images",
              protocol: "openai-image",
              baseUrl: "https://relay.example/v1",
              apiKey: "test-key",
              enabled: true,
              capabilities: ["image"],
              models: ["gpt-image-1.5", "gpt-image-2.6-flare"],
            },
          ],
        },
        {},
      ),
    );
    const app = Fastify();
    await registerImageModelRoutes(app);
    try {
      const response = await app.inject({
        method: "GET",
        url: "/api/image-models",
      });
      expect(response.statusCode).toBe(200);
      const [older, flare] = response.json().models;
      expect(older).toMatchObject({
        id: "relay/images:gpt-image-1.5",
        supportsOutputFormat: true,
      });
      expect(older).not.toHaveProperty("supportsGifAnimation");
      expect(older).toHaveProperty("optionsProvider", "openai");
      expect(flare).toMatchObject({
        supportsOutputFormat: true,
        supportsGifAnimation: true,
        optionsProvider: "openai",
      });
    } finally {
      await app.close();
    }
  });

  it.each(
    [["chat"], ["image"], ["chat", "image", "video"]].map((capabilities) => ({
      capabilities: capabilities as ProviderCapability[],
    })),
  )(
    "categorizes mixed OpenAI models independently of API capabilities $capabilities",
    async ({ capabilities }) => {
      const env = loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "openai",
              connectionId: "openai-all",
              protocol: "responses",
              baseUrl: "https://api.openai.example/v1",
              apiKey: "test-key",
              capabilities,
              models: ["dall-e-3", "gpt-4", "sora-2", "gpt-4", "dall-e-3"],
              enabled: true,
            },
          ],
        },
        {},
      );
      registerAllProviders(env);
      const app = Fastify();
      await registerModelRoutes(app, env);
      await registerImageModelRoutes(app);
      await registerVideoModelRoutes(app);
      try {
        const chat = (
          await app.inject({ method: "GET", url: "/api/models" })
        ).json().models;
        const image = (
          await app.inject({ method: "GET", url: "/api/image-models" })
        ).json().models;
        const video = (
          await app.inject({ method: "GET", url: "/api/video-models" })
        ).json().models;
        expect(chat.map((model: { id: string }) => model.id)).toEqual([
          "openai/openai-all:gpt-4",
        ]);
        expect(image.map((model: { id: string }) => model.id)).toEqual([
          "openai/openai-all:dall-e-3",
        ]);
        expect(video.map((model: { id: string }) => model.id)).toEqual([
          "openai/openai-all:sora-2",
        ]);
        expect(JSON.stringify({ chat, image })).not.toContain("test-key");
      } finally {
        await app.close();
      }
    },
  );

  it("does not expose legacy OpenAI models from the retired variables", async () => {
    const models = await getModels({
      OPENAI_API_KEY: "legacy-key",
      OPENAI_API_BASE: "https://legacy.example/v1",
    });

    expect(models).toEqual([]);
  });

  it("keeps official Google models and exposes configured connection models without keys", async () => {
    const models = await getModels({
      GOOGLE_API_KEY: "google-key",
      LOOMIC_PROVIDER_CHANGE2PRO_ENABLED: "true",
      LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL: "https://api.change2pro.com",
      LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_API_KEY: "responses-key",
      LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_MODELS: "gpt-6-astra",
    });

    expect(models.map((model) => model.id)).toContain(
      "google:gemini-2.5-flash",
    );
    expect(models.map((model) => model.id)).toContain(
      "change2pro/responses:gpt-6-astra",
    );
    expect(JSON.stringify(models)).not.toContain("responses-key");
  });
});
