import Fastify from "fastify";
import { describe, expect, it } from "vitest";

import { loadServerEnv } from "../config/env.js";
import { registerModelRoutes } from "./models.js";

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
