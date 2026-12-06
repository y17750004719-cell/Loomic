import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAICompletions, ChatOpenAIResponses } from "@langchain/openai";
import { createAgent } from "langchain";
import { describe, expect, it, vi } from "vitest";

import type { ProviderConnection, ServerEnv } from "../config/env.js";
import {
  createDefaultModelSpecifier,
  createLoomicDeepAgent,
  createStreamingChatModel,
} from "./deep-agent.js";

vi.mock("langchain", { spy: true });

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

it("adds media execution guidance to the workspace Skills section", () => {
  const agent = createLoomicDeepAgent({
    env: testEnv([deepSeekConnection("test-key")]),
    canvasId: "test-canvas",
    workspaceSkills: [
      {
        name: "image-prompt",
        description: "Build an image prompt.",
        path: "/workspace/skills/image-prompt/SKILL.md",
        content: "Build an image prompt.",
        files: [],
      },
    ],
  });
  try {
    const prompt = vi.mocked(createAgent).mock.lastCall?.[0].systemPrompt;
    expect(typeof prompt).toBe("string");
    const skillsSection = String(prompt).split("## Skills\n")[1];
    expect(skillsSection).toContain("**image-prompt**");
    expect(skillsSection).toContain(
      "pass the final prompt directly to generate_image or generate_video",
    );
    expect(skillsSection).toContain(
      "Skip generation only if the user explicitly asks for prompt text only or asks to defer generation",
    );
  } finally {
    agent.dispose?.();
  }
});

it("omits the Skills section when the workspace provides no skills", () => {
  const agent = createLoomicDeepAgent({
    env: testEnv([deepSeekConnection("test-key")]),
    canvasId: "test-canvas",
    workspaceSkills: [],
  });
  try {
    const prompt = vi.mocked(createAgent).mock.lastCall?.[0].systemPrompt;
    expect(typeof prompt).toBe("string");
    expect(prompt).not.toContain("## Skills");
  } finally {
    agent.dispose?.();
  }
});

it("requires the exact route for a system-assigned connection ID", () => {
  const connection: ProviderConnection = {
    providerId: "change2pro",
    connectionId: "conn-00000000-0000-4000-8000-000000000000",
    protocol: "responses",
    apiKey: "test-key",
    baseUrl: "https://relay.test",
    capabilities: ["chat"],
    models: ["gpt-6.1-sol"],
    enabled: true,
  };
  const env = testEnv([connection]);
  expect(
    createStreamingChatModel(
      `change2pro/${connection.connectionId}:gpt-6.1-sol`,
      env,
    ),
  ).toBeInstanceOf(ChatOpenAIResponses);
  expect(
    createDefaultModelSpecifier({ ...env, agentModel: "gpt-6.1-sol" }),
  ).toBe(`change2pro/${connection.connectionId}:gpt-6.1-sol`);
  expect(createStreamingChatModel("gpt-6.1-sol", env)).toBeInstanceOf(
    ChatOpenAIResponses,
  );
  const other = { ...connection, providerId: "backup" };
  const ambiguous = testEnv([connection, other]);
  expect(() => createStreamingChatModel("gpt-6.1-sol", ambiguous)).toThrow(
    "Ambiguous chat model",
  );
  expect(() => createStreamingChatModel("unlisted-model", env)).toThrow(
    "No configured chat connection",
  );
  expect(
    createStreamingChatModel(
      `backup/${other.connectionId}:gpt-6.1-sol`,
      ambiguous,
    ),
  ).toBeInstanceOf(ChatOpenAIResponses);
  for (const route of ["responses", "chat-responses"]) {
    expect(() =>
      createStreamingChatModel(`change2pro/${route}:gpt-6.1-sol`, env),
    ).toThrow();
  }
});

describe("DeepSeek Agent routing", () => {
  it.each([
    ["gemini-2.0-flash", undefined],
    ["gemini-2.5-flash", { includeThoughts: true, thinkingBudget: -1 }],
    ["gemini-3.1-pro-preview", { includeThoughts: true }],
  ] as const)("uses the Gemini thinking contract for %s", (name, expected) => {
    const connection: ProviderConnection = {
      providerId: "relay",
      connectionId: "chat",
      protocol: "gemini",
      apiKey: "key",
      baseUrl: "https://relay.test",
      capabilities: ["chat"],
      models: [name],
      enabled: true,
    };
    const model = createStreamingChatModel(
      `relay/chat:${name}`,
      testEnv([connection]),
    );
    expect(model).toBeInstanceOf(ChatGoogleGenerativeAI);
    expect((model as ChatGoogleGenerativeAI).thinkingConfig).toEqual(expected);
  });
  it("resolves a chat alias with explicit category and thinking overrides", () => {
    const connection: ProviderConnection = {
      providerId: "relay",
      connectionId: "chat",
      protocol: "gemini",
      apiKey: "key",
      baseUrl: "https://relay.test",
      capabilities: ["chat"],
      models: ["image-named-chat"],
      enabled: true,
      modelRules: {
        "image-named-chat": {
          category: "chat",
          baseModel: "gemini-2.5-flash",
          supportsThinking: false,
        },
      },
    };
    const model = createStreamingChatModel(
      "relay/chat:image-named-chat",
      testEnv([connection]),
    ) as ChatGoogleGenerativeAI;
    expect(model.model).toBe("image-named-chat");
    expect(model.thinkingConfig).toBeUndefined();
  });
  it("keeps ZHENZHEN-hosted DeepSeek models on the ZHENZHEN Chat Completions route", () => {
    const model = createStreamingChatModel(
      "ZHENZHEN/z-chat:deepseek/deepseek-v4.1-flash",
      testEnv([
        {
          providerId: "ZHENZHEN",
          connectionId: "z-chat",
          protocol: "chat-completions",
          apiKey: "z-key",
          baseUrl: "https://api.seedance.nz/v1",
          capabilities: ["chat"],
          models: ["deepseek/deepseek-v4.1-flash"],
          enabled: true,
        },
      ]),
    );
    expect(model).toBeInstanceOf(ChatOpenAICompletions);
    expect((model as ChatOpenAICompletions).model).toBe(
      "deepseek/deepseek-v4.1-flash",
    );
    expect((model as ChatOpenAICompletions).clientConfig.baseURL).toBe(
      "https://api.seedance.nz/v1",
    );
  });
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
