import { ChatOpenAICompletions, ChatOpenAIResponses } from "@langchain/openai";
import { describe, expect, it } from "vitest";

import type { ProviderConnection, ServerEnv } from "../config/env.js";
import { createStreamingChatModel } from "./deep-agent.js";

function deepSeekConnection(
  apiKey?: string,
  protocol: ProviderConnection["protocol"] = "responses",
): ProviderConnection {
  return {
    providerId: "deepseek",
    connectionId: "deepseek-official",
    protocol,
    ...(apiKey ? { apiKey } : {}),
    baseUrl: "https://api.deepseek.com",
    capabilities: ["chat"],
    models: ["deepseek-flash"],
    enabled: true,
  };
}

function testEnv(providerConnections: ProviderConnection[]): ServerEnv {
  return {
    dataRoot: "/tmp/loomic-test",
    authMode: "local",
    agentBackendMode: "state",
    agentModel: "deepseek/deepseek-official:deepseek-flash",
    providerConnections,
    localStorageRoot: "/tmp/loomic-test/storage",
    port: 3001,
    version: "test",
    webOrigin: "http://localhost:3000",
  };
}

describe("DeepSeek Agent routing", () => {
  it("uses Responses by default for the canonical official connection", () => {
    const model = createStreamingChatModel(
      "deepseek/deepseek-official:deepseek-flash",
      testEnv([deepSeekConnection("test-key")]),
    );

    expect(model).toBeInstanceOf(ChatOpenAIResponses);
  });

  it("routes the official connection through Chat Completions when selected", () => {
    const model = createStreamingChatModel(
      "deepseek/deepseek-official:deepseek-flash",
      testEnv([deepSeekConnection("test-key", "chat-completions")]),
    );

    expect(model).toBeInstanceOf(ChatOpenAICompletions);
  });

  it("requires a key for an enabled official route", () => {
    expect(() =>
      createStreamingChatModel(
        "deepseek/deepseek-official:deepseek-flash",
        testEnv([deepSeekConnection()]),
      ),
    ).toThrow("DeepSeek official API key is not configured.");
  });
});
