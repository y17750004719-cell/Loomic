import { afterEach, describe, expect, it } from "vitest";

import { loadServerEnv } from "../../config/env.js";
import { registerAllProviders } from "./register-all.js";
import { clearProviders, getAvailableImageModels } from "./registry.js";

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
});
