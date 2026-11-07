import { afterEach, describe, expect, it } from "vitest";

import { loadServerEnv } from "../../config/env.js";
import { registerAllProviders } from "./register-all.js";
import {
  clearProviders,
  getAvailableImageModels,
  getAvailableVideoModels,
  resolveVideoProviderName,
} from "./registry.js";

describe("registerAllProviders OpenAI connections", () => {
  afterEach(() => clearProviders());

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
