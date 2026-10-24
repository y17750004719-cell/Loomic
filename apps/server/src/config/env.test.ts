import { describe, expect, it } from "vitest";

import { DEFAULT_AGENT_MODEL, loadServerEnv } from "./env.js";

describe("loadServerEnv AI routes", () => {
  it("keeps manual cleanup disabled unless a server-only token is configured", () => {
    expect(loadServerEnv({}, {}).adminCleanupToken).toBeUndefined();
    expect(
      loadServerEnv(
        {},
        { LOOMIC_ADMIN_CLEANUP_TOKEN: "  maintenance-secret  " },
      ).adminCleanupToken,
    ).toBe("maintenance-secret");
    expect(
      loadServerEnv(
        { adminCleanupToken: "override" },
        { LOOMIC_ADMIN_CLEANUP_TOKEN: "env" },
      ).adminCleanupToken,
    ).toBe("override");
  });

  it("parses local single-user settings without removing provider routes", () => {
    const env = loadServerEnv(
      {},
      {
        LOOMIC_AUTH_MODE: "local",
        LOOMIC_LOCAL_USER_EMAIL: "maker@local.test",
        LOOMIC_STORAGE_ROOT: "/tmp/loomic-storage",
      },
    );

    expect(env.authMode).toBe("local");
    expect(env).not.toHaveProperty("localUserEmail");
    expect(env.localStorageRoot).toBe("/tmp/loomic-storage");
  });

  it("ignores the retired generic OpenAI variables", () => {
    const env = loadServerEnv(
      {},
      {
        OPENAI_API_KEY: "legacy-key",
        OPENAI_API_BASE: "https://legacy.example/v1",
      },
    );

    expect(env.agentModel).toBe(DEFAULT_AGENT_MODEL);
    expect(env.providerConnections).toEqual([]);
    expect(env).not.toHaveProperty("openAIApiKey");
    expect(env).not.toHaveProperty("openAIApiBase");
  });

  it("chooses an enabled chat connection and ignores image-only credentials", () => {
    const env = loadServerEnv(
      {},
      {
        LOOMIC_PROVIDER_CHANGE2PRO_ENABLED: "true",
        LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL: "https://api.change2pro.com",
        LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI_API_KEY: "chat-key",
        LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI_MODELS: "gemini-3.8-flash",
        LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_GEMINI_API_KEY: "image-key",
        LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_GEMINI_MODELS: "gemini-image-model",
      },
    );

    expect(env.agentModel).toBe("change2pro/gemini:gemini-3.8-flash");
  });

  it("does not register Gemini chat when its model list is empty", () => {
    const env = loadServerEnv(
      {},
      {
        LOOMIC_PROVIDER_CHANGE2PRO_ENABLED: "true",
        LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL: "https://api.change2pro.com",
        LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI_API_KEY: "chat-key",
        LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI_MODELS: "",
        LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_GEMINI_API_KEY: "image-key",
        LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_GEMINI_MODELS:
          "gemini-3-pro-image-preview",
      },
    );

    expect(env.providerConnections).toEqual([
      expect.objectContaining({
        connectionId: "image-gemini",
        capabilities: ["image"],
      }),
    ]);
    expect(
      env.providerConnections.map((connection) => connection.connectionId),
    ).not.toContain("chat-gemini");
  });

  it("does not register a connection when its API key is empty", () => {
    const env = loadServerEnv(
      {},
      {
        LOOMIC_PROVIDER_CHANGE2PRO_ENABLED: "true",
        LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL: "https://api.change2pro.com",
        LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_MODELS: "gpt-6-sol",
      },
    );

    expect(env.providerConnections).toEqual([]);
  });

  it("preserves the official Google default when configured", () => {
    const env = loadServerEnv({}, { GOOGLE_API_KEY: "google-key" });

    expect(env.agentModel).toBe("gemini-2.5-flash");
  });
});
