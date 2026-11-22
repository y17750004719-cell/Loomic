import { imageEraseBindingFor } from "@loomic/shared";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { ZhenzhenImageProvider } from "@loomic/addon-zhenzhen/server/image-adapter";
import { loadServerEnv } from "../../config/env.js";
import { registerImageModelRoutes } from "../../http/image-models.js";
import { registerVideoModelRoutes } from "../../http/video-models.js";
import { ZHENZHEN_CONNECTIONS } from "../../providers/zhenzhen/zhenzhen-config.js";
import { ZhenzhenVideoProvider } from "../../providers/zhenzhen/zhenzhen-video-adapter.js";
import { registerAllProviders } from "./register-all.js";
import {
  clearProviders,
  getAvailableImageModels,
  getAvailableVideoModels,
  getImageProvider,
  getVideoProvider,
  resolveVideoProviderName,
} from "./registry.js";

describe("registerAllProviders OpenAI connections", () => {
  afterEach(() => clearProviders());

  it("keeps ZHENZHEN chat, image and supported video models on separate connections", () => {
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: ZHENZHEN_CONNECTIONS.map((config) => ({
            ...config,
            capabilities: [...config.capabilities],
            apiKey: "shared-key",
            enabled: true,
            models:
              config.connectionId === "z-chat"
                ? ["zhenzhen/gk-4.6"]
                : config.connectionId === "z-image"
                  ? ["zhenzhen-image-g-v2.6-flare"]
                  : ["zhenzhen-video-v31-quality", "minimax-h3"],
          })),
        },
        {},
      ),
    );
    expect(getImageProvider("ZHENZHEN/z-image")).toBeInstanceOf(
      ZhenzhenImageProvider,
    );
    expect(getVideoProvider("ZHENZHEN/z-video")).toBeInstanceOf(
      ZhenzhenVideoProvider,
    );
    expect(getAvailableImageModels().map((model) => model.id)).toEqual([
      "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare",
    ]);
    expect(getAvailableVideoModels()).toMatchObject([
      {
        id: "ZHENZHEN/z-video:zhenzhen-video-v31-quality",
        details: { limits: { maxInputImages: 2, allowedDurations: [8] } },
      },
    ]);
    expect(getAvailableVideoModels()).toHaveLength(1);
  });

  it("publishes erase capability only for the supported connection, protocol and model", async () => {
    const openai = [
      "gpt-image-2.5-flare",
      "gpt-image-2.5-sunburst",
      "gpt-image-2.6-flare",
      "gpt-image-2.6-sunburst",
    ];
    const zhenzhen = [
      "zhenzhen-image-g-v2.6-flare",
      "zhenzhen-image-g-v2.6-sunburst",
    ];
    const connection = {
      enabled: true,
      apiKey: "fixture",
      baseUrl: "https://relay.test/v1",
      capabilities: ["image"] as const,
    };
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              ...connection,
              providerId: "change2pro",
              connectionId: "image-openai",
              protocol: "openai-image",
              models: [...openai, "gpt-image-1"],
            },
            {
              ...connection,
              providerId: "change2pro",
              connectionId: "wrong-protocol",
              protocol: "responses",
              models: openai,
            },
            {
              ...connection,
              providerId: "change2pro",
              connectionId: "other-image",
              protocol: "openai-image",
              models: openai,
            },
            {
              ...connection,
              providerId: "change2pro",
              connectionId: "image-gemini",
              protocol: "gemini",
              models: ["nano-banana-2.1"],
            },
            {
              ...connection,
              providerId: "ZHENZHEN",
              connectionId: "z-image",
              protocol: "openai-image",
              models: [...zhenzhen, "zhenzhen-image-g-v2.6-lowprice"],
            },
          ].map((item) => ({ ...item, capabilities: [...item.capabilities] })),
        },
        {},
      ),
    );

    const app = Fastify();
    try {
      await registerImageModelRoutes(app);
      const response = await app.inject("/api/image-models");
      expect(response.statusCode).toBe(200);
      const models = response.json().models as ReturnType<
        typeof getAvailableImageModels
      >;
      expect(
        models.flatMap((model) => imageEraseBindingFor(model) ?? []),
      ).toEqual([
        ...openai.map((modelId) => ({
          connectionId: "change2pro/image-openai",
          modelId,
        })),
        { connectionId: "change2pro/image-gemini", modelId: "nano-banana-2.1" },
        ...zhenzhen.map((modelId) => ({
          connectionId: "ZHENZHEN/z-image",
          modelId,
        })),
      ]);
      for (const model of models.filter(imageEraseBindingFor)) {
        const fields = model.imageCapabilities?.requestFields;
        if (model.providerId === "ZHENZHEN") {
          expect(model.imageCapabilities?.regionEdit).toBe("mask");
          expect(fields).toEqual(
            expect.arrayContaining(["images", "mask_url", "markup_url"]),
          );
        } else if (model.protocol === "gemini") {
          expect(model.imageCapabilities?.regionEdit).toBe("reference-images");
          expect(fields).toContain("contents");
        } else {
          expect(model.imageCapabilities?.regionEdit).toBe("mask");
          expect(fields).toEqual(expect.arrayContaining(["image[]", "mask"]));
        }
      }
      expect(
        models.find((model) => model.model?.endsWith("lowprice"))
          ?.imageCapabilities?.requestFields,
      ).not.toContain("mask_url");
    } finally {
      await app.close();
    }
  });

  it("exposes saved MiniMax H3 OW models through the video directory with ZHENZHEN routing", async () => {
    const models = ["minimax-h3-ow-i2v-fast", "minimax-h3-ow-t2v"];
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "ZHENZHEN",
              connectionId: "z-video",
              protocol: "openai-video",
              baseUrl: "https://api.seedance.nz/v1",
              capabilities: ["video"],
              apiKey: "video-key",
              models: [...models, "minimax-h3-ow-i2v-fast"],
              enabled: true,
            },
          ],
        },
        {},
      ),
    );
    const app = Fastify();
    try {
      await registerVideoModelRoutes(app);
      const response = await app.inject({
        method: "GET",
        url: "/api/video-models",
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().models).toHaveLength(2);
      expect(response.json().models).toMatchObject(
        models.map((model) => ({
          id: `ZHENZHEN/z-video:${model}`,
          model,
          provider: "ZHENZHEN/z-video",
          providerId: "ZHENZHEN",
          connectionId: "z-video",
          protocol: "openai-video",
          capabilities: {
            textToVideo: true,
            imageToVideo: true,
            videoToVideo: true,
          },
          limits: {
            maxInputImages: 9,
            allowedDurations: [5, 10, 15],
            allowedResolutions: ["480p", "720p", "1080p"],
          },
        })),
      );
      for (const model of models)
        expect(resolveVideoProviderName(`ZHENZHEN/z-video:${model}`)).toBe(
          "ZHENZHEN/z-video",
        );
    } finally {
      await app.close();
    }
  });

  it("routes the existing ZHENZHEN connection to async without changing historical model IDs", () => {
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "ZHENZHEN",
              connectionId: "z-image",
              protocol: "openai-image",
              apiKey: "existing-key",
              baseUrl: "https://api.seedance.nz/v1",
              capabilities: ["image"],
              models: [
                "zhenzhen-image-g-v2.6-sunburst",
                "zhenzhen-image-nb-2.1",
                "gpt-4",
                "sora-2",
              ],
              enabled: true,
            },
            {
              providerId: "ZHENZHEN",
              connectionId: "custom-relay",
              protocol: "openai-image",
              apiKey: "relay-key",
              baseUrl: "https://relay.test/v1",
              capabilities: ["image"],
              models: ["gpt-image-2.6-flare"],
              enabled: true,
            },
          ],
        },
        {},
      ),
    );
    expect(getImageProvider("ZHENZHEN/z-image")).toBeInstanceOf(
      ZhenzhenImageProvider,
    );
    expect(getImageProvider("ZHENZHEN/custom-relay")).not.toBeInstanceOf(
      ZhenzhenImageProvider,
    );
    expect(getAvailableImageModels()).toMatchObject([
      {
        id: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst",
        supportsGifAnimation: true,
        connectionId: "z-image",
      },
      { id: "ZHENZHEN/z-image:zhenzhen-image-nb-2.1" },
      { id: "ZHENZHEN/custom-relay:gpt-image-2.6-flare" },
    ]);
    expect(getAvailableImageModels()[1]?.supportsOutputFormat).toBeUndefined();
    expect(getAvailableVideoModels()).toEqual([]);
  });

  it("does not register an image provider from the retired generic OpenAI variables", () => {
    registerAllProviders(
      loadServerEnv(
        {},
        {
          OPENAI_API_KEY: "legacy-key",
          OPENAI_API_BASE: "https://legacy.example/v1",
        },
      ),
    );

    expect(getAvailableImageModels()).toEqual([]);
  });

  it("registers GPT image models only under the configured image connection", () => {
    registerAllProviders(
      loadServerEnv(
        {},
        {
          LOOMIC_PROVIDER_CHANGE2PRO_ENABLED: "true",
          LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL: "https://api.change2pro.com",
          LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_OPENAI_API_KEY: "image-key",
          LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_OPENAI_MODELS: "gpt-image-test",
        },
      ),
    );

    expect(getAvailableImageModels()).toMatchObject([
      {
        id: "change2pro/image-openai:gpt-image-test",
        provider: "change2pro/image-openai",
        connectionId: "image-openai",
      },
    ]);
  });

  it("selects the image implementation from protocol instead of connection ID", () => {
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "openai",
              connectionId: "image-backup",
              protocol: "openai-image",
              apiKey: "image-key",
              baseUrl: "https://api.openai.example/v1",
              capabilities: ["image"],
              models: ["dall-e-test"],
              enabled: true,
            },
          ],
        },
        {},
      ),
    );

    expect(getAvailableImageModels()).toMatchObject([
      {
        id: "openai/image-backup:dall-e-test",
        provider: "openai/image-backup",
      },
    ]);
  });

  it("marks GPT Image 2.6 GIF support by model ID for official and relay connections", () => {
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "openai",
              connectionId: "official",
              protocol: "openai-image",
              apiKey: "official-key",
              baseUrl: "https://api.openai.com/v1",
              capabilities: ["image"],
              models: [
                "gpt-image-2.6-sunburst",
                "gpt-image-2.6-flare",
                "gpt-image-1.5",
              ],
              enabled: true,
            },
            {
              providerId: "openai",
              connectionId: "relay",
              protocol: "openai-image",
              apiKey: "relay-key",
              baseUrl: "https://relay.example/v1",
              capabilities: ["image"],
              models: ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
              enabled: true,
            },
          ],
        },
        {},
      ),
    );

    const models = getAvailableImageModels();
    for (const model of models) {
      expect(model.supportsOutputFormat).toBe(true);
      expect(model.optionsProvider).toBe("openai");
    }
    expect(
      models.find(
        (model) => model.id === "openai/official:gpt-image-2.6-sunburst",
      )?.supportsGifAnimation,
    ).toBe(true);
    expect(
      models.find((model) => model.id === "openai/official:gpt-image-1.5")
        ?.supportsGifAnimation,
    ).toBeUndefined();
    expect(
      models.find((model) => model.id === "openai/relay:gpt-image-2.6-sunburst")
        ?.supportsGifAnimation,
    ).toBe(true);
    expect(
      models.find((model) => model.id === "openai/relay:gpt-image-2.6-flare")
        ?.supportsGifAnimation,
    ).toBe(true);
  });

  it.each(["responses", "chat-completions", "openai-image", "gemini"] as const)(
    "recognizes image 2.6 aliases only through OpenAI adapters using %s",
    (protocol) => {
      registerAllProviders(
        loadServerEnv(
          {
            providerConnections: [
              {
                providerId: "relay",
                connectionId: "image",
                protocol,
                apiKey: "key",
                baseUrl: "https://relay.example/v1",
                capabilities: ["image"],
                enabled: true,
                models: ["zhenzhen-image-g-v2.6-lowprice"],
              },
            ],
          },
          {},
        ),
      );
      expect(getAvailableImageModels()).toMatchObject([
        {
          id: "relay/image:zhenzhen-image-g-v2.6-lowprice",
          model: "zhenzhen-image-g-v2.6-lowprice",
        },
      ]);
      const model = getAvailableImageModels()[0];
      expect(model?.supportsGifAnimation).toBe(
        protocol === "gemini" ? undefined : true,
      );
      expect(model?.supportsOutputFormat).toBe(
        protocol === "gemini" ? undefined : true,
      );
      expect(model?.optionsProvider).toBe(
        protocol === "gemini" ? "gemini" : "openai",
      );
    },
  );

  it.each(["responses", "chat-completions", "openai-image", "gemini"] as const)(
    "advertises standard formats only for GPT Image models using %s",
    (protocol) => {
      registerAllProviders(
        loadServerEnv(
          {
            providerConnections: [
              {
                providerId: "relay",
                connectionId: "image",
                protocol,
                apiKey: "key",
                baseUrl: "https://relay.example/v1",
                capabilities: ["image"],
                enabled: true,
                models: [
                  "gpt-image-1",
                  "gpt-image-1-mini",
                  "gpt-image-1.5",
                  "gpt-image-2",
                  "gpt-image-2.5",
                  "dall-e-3",
                  "gemini-2.5-flash-image",
                ],
              },
            ],
          },
          {},
        ),
      );
      for (const model of getAvailableImageModels()) {
        expect(model.supportsOutputFormat).toBe(
          protocol !== "gemini" && model.model?.startsWith("gpt-image-")
            ? true
            : undefined,
        );
        expect(model.supportsGifAnimation).toBeUndefined();
        expect(model.optionsProvider).toBe(
          protocol !== "gemini" &&
            (model.model?.startsWith("gpt-image-") ||
              (model.model?.includes("gemini") &&
                model.model.includes("image")))
            ? "openai"
            : protocol === "gemini"
              ? "gemini"
              : undefined,
        );
        if (model.model === "gemini-2.5-flash-image" && protocol !== "gemini")
          expect(model.imageCapabilities?.requestFields).toEqual([
            "aspect_ratio",
            "quality",
          ]);
      }
    },
  );

  it.each(["responses", "chat-completions", "openai-image", "gemini"] as const)(
    "registers only unique image models from a mixed %s connection",
    (protocol) => {
      registerAllProviders(
        loadServerEnv(
          {
            providerConnections: [
              {
                providerId: "mixed",
                connectionId: "all",
                protocol,
                apiKey: "key",
                baseUrl: "https://api.example.test/v1",
                capabilities: ["chat"],
                models: ["gpt-4", "dall-e-3", "dall-e-3", "sora-2"],
                enabled: true,
              },
            ],
          },
          {},
        ),
      );
      expect(getAvailableImageModels().map((model) => model.id)).toEqual([
        "mixed/all:dall-e-3",
      ]);
    },
  );

  it("does not register media for disabled, keyless or chat-only model lists", () => {
    const base = {
      providerId: "mixed",
      connectionId: "all",
      protocol: "responses" as const,
      apiKey: "key",
      baseUrl: "https://api.example.test/v1",
      capabilities: ["image" as const],
      models: ["dall-e-3"],
      enabled: true,
    };
    registerAllProviders(
      loadServerEnv(
        {
          providerConnections: [
            { ...base, enabled: false },
            { ...base, apiKey: "" },
            { ...base, models: ["gpt-4"] },
          ],
        },
        {},
      ),
    );
    expect(getAvailableImageModels()).toEqual([]);
    expect(getAvailableVideoModels()).toEqual([]);
  });

  it.each(["responses", "chat-completions", "openai-image", "gemini"] as const)(
    "registers classified video models on %s without changing legacy providers",
    (protocol) => {
      const model = protocol === "gemini" ? "veo-2.0-generate-001" : "sora-2";
      registerAllProviders(
        loadServerEnv(
          {
            metasoApiKey: "legacy-key",
            providerConnections: [
              {
                providerId: "mixed",
                connectionId: "all",
                protocol,
                apiKey: "key",
                baseUrl: "https://api.example.test",
                capabilities: ["chat"],
                models: ["gpt-4", "dall-e-3", model, model],
                enabled: true,
              },
            ],
          },
          {},
        ),
      );
      expect(getAvailableVideoModels().map((item) => item.id)).toEqual([
        "metaso/minimax-h3",
        `mixed/all:${model}`,
      ]);
      expect(resolveVideoProviderName(`mixed/all:${model}`)).toBe("mixed/all");
      expect(getAvailableImageModels().map((item) => item.id)).toEqual([
        "mixed/all:dall-e-3",
      ]);
    },
  );
});
