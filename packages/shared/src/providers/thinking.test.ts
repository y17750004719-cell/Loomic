import { describe, expect, it } from "vitest";
import {
  getGeminiThinkingConfig,
  getVertexThinkingOptions,
  resolveChatModelThinkingCapability,
} from "./thinking.js";

describe("chat model thinking capability", () => {
  const full = ["default", "off", "low", "medium", "high", "xhigh"];
  it.each([
    ["responses", "gpt-5.2", full],
    ["chat-completions", "gpt-5.2-pro", ["default", "medium", "high", "xhigh"]],
    ["responses", "gpt-6", full],
    ["responses", "openai/gpt-6.1-sol", full],
    ["responses", "gpt-6.2-astra", full],
    ["openai-image", "gpt-7", full],
    [
      "chat-completions",
      "gpt-8-pro-2026-12-01",
      ["default", "medium", "high", "xhigh"],
    ],
    ["responses", "gpt-9-codex", ["default", "low", "medium", "high", "xhigh"]],
    ["responses", "gpt-6.2-chat-latest", []],
    [
      "responses",
      "claude-3.7-sonnet",
      ["default", "off", "low", "medium", "high"],
    ],
    [
      "chat-completions",
      "claude-3-7-sonnet",
      ["default", "off", "low", "medium", "high"],
    ],
    [
      "openai-image",
      "anthropic/claude-opus-4-6",
      ["default", "off", "low", "medium", "high"],
    ],
    ["responses", "claude-4.5", ["default", "off", "low", "medium", "high"]],
    ["responses", "claude-3-5-sonnet", []],
    ["responses", "o3", ["default", "low", "medium", "high"]],
    ["responses", "gpt-5-chat-latest", []],
    ["responses", "openai/gpt-5.2-chat-latest", []],
    ["responses", "o1-mini", []],
    ["chat-completions", "openai/o1-preview-2024-09-12", []],
    ["gemini", "gemini-3-pro-preview", ["default", "low", "high"]],
    ["gemini", "gemini-3.1-pro-preview", ["default", "low", "medium", "high"]],
    [
      "gemini",
      "gemini-3-flash-preview",
      ["default", "off", "low", "medium", "high"],
    ],
    ["google", "gemini-2.5-pro", ["default", "low", "medium", "high"]],
    ["vertex", "gemini-2.5-flash", ["default", "off", "low", "medium", "high"]],
    ["chat-completions", "deepseek-v4-pro", full],
    ["chat-completions", "deepseek/deepseek-v4.1-flash", full],
    ["responses", "deepseek-flash", full],
    ["responses", "deepseek-reasoner", full],
    ["chat-completions", "deepseek-chat", full],
    ["responses", "gpt-4o", []],
    ["chat-completions", "gpt-3.5-turbo", []],
    ["gemini", "custom", []],
  ])("%s / %s", (protocol, model, efforts) => {
    expect(
      resolveChatModelThinkingCapability({ protocol, model }),
    ).toMatchObject({
      supported: efforts.length > 0,
      efforts,
    });
  });

  it("keeps migration overrides and rejects discovery flags for known chat-only models", () => {
    const resolve = (
      model: string,
      overrides: Partial<
        Parameters<typeof resolveChatModelThinkingCapability>[0]
      >,
    ) =>
      resolveChatModelThinkingCapability({
        protocol: "responses",
        model,
        ...overrides,
      });
    expect(
      resolve("deepseek-v4-pro", { rule: { thinkingMode: "toggle" } }),
    ).toMatchObject({ mode: "toggle", efforts: ["default", "off", "on"] });
    expect(
      resolve("gpt-6.2-sol", { rule: { supportsThinking: false } }).supported,
    ).toBe(false);
    expect(
      resolve("claude-4", { rule: { thinkingMode: "none" } }).supported,
    ).toBe(false);
    for (const model of [
      "gpt-4.1",
      "gpt-3.5-turbo",
      "gpt-6-chat",
      "o1-preview",
    ]) {
      expect(
        resolve(model, {
          discoveredThinking: true,
          rule: { supportsThinking: true },
        }).supported,
      ).toBe(false);
    }
    for (const overrides of [
      { discoveredThinking: true },
      { rule: { supportsThinking: true } },
    ]) {
      expect(resolve("custom", overrides).efforts).toEqual([
        "default",
        "low",
        "medium",
        "high",
      ]);
    }
    expect(
      resolve("gemini-3.1-pro", {
        protocol: "gemini",
        rule: { thinkingEfforts: ["high", "xhigh"] },
      }).efforts,
    ).toEqual(["default", "high"]);
  });

  it("resolves aliases and honors discovery, plugin and model rule overrides", () => {
    const input = {
      protocol: "responses",
      model: "relay",
      baseModel: "openai/o3",
    };
    expect(resolveChatModelThinkingCapability(input).efforts).toEqual([
      "default",
      "low",
      "medium",
      "high",
    ]);
    expect(
      resolveChatModelThinkingCapability({
        ...input,
        discoveredThinking: false,
      }).supported,
    ).toBe(false);
    expect(
      resolveChatModelThinkingCapability({
        protocol: "gemini",
        model: "unknown",
        rule: { supportsThinking: true },
        discoveredThinking: true,
      }),
    ).toMatchObject({ supported: false, mode: "none", efforts: [] });
    expect(
      resolveChatModelThinkingCapability({
        ...input,
        rule: {
          thinkingEfforts: [
            "xhigh",
            "high",
            "off",
            "on",
            "medium",
            "low",
            "high",
          ],
        },
      }).efforts,
    ).toEqual(["default", "off", "on", "low", "medium", "high", "xhigh"]);
    const pluginCapability = {
      supported: true,
      mode: "toggle",
      efforts: ["default", "off", "on"],
      defaultEffort: "default",
    } as const;
    expect(
      resolveChatModelThinkingCapability({ ...input, pluginCapability }),
    ).toEqual(pluginCapability);
    expect(
      resolveChatModelThinkingCapability({
        ...input,
        pluginCapability,
        rule: { thinkingEfforts: ["default", "high", "high"] },
      }).efforts,
    ).toEqual(["default", "high"]);
    expect(
      resolveChatModelThinkingCapability({
        ...input,
        pluginCapability,
        rule: { supportsThinking: false },
      }).supported,
    ).toBe(false);
  });
});

describe("Gemini and Vertex thinking parameters", () => {
  it("honors explicit level rules without a base model", () => {
    const rule = { thinkingEfforts: ["high", "off", "on"] } as const;
    expect(getGeminiThinkingConfig("relay", undefined, "high", rule)).toEqual({
      includeThoughts: true,
      thinkingLevel: "HIGH",
    });
    expect(getVertexThinkingOptions("relay", undefined, "high", rule)).toEqual({
      thinkingLevel: "HIGH",
    });
    expect(
      getVertexThinkingOptions("relay", undefined, "medium", rule),
    ).toEqual({});
    expect(getGeminiThinkingConfig("relay", undefined, "on", rule)).toEqual({
      includeThoughts: true,
    });
  });
  it.each([
    ["off", "MINIMAL", "LOW", 0],
    ["low", "LOW", "LOW", 1024],
    ["medium", "MEDIUM", "MEDIUM", 8192],
    ["high", "HIGH", "HIGH", 24576],
  ] as const)(
    "maps %s for Gemini 3 and 2.5 Flash",
    (effort, level, vertexLevel, budget) => {
      expect(
        getGeminiThinkingConfig("gemini-3-flash-preview", undefined, effort),
      ).toEqual({
        includeThoughts: effort !== "off",
        thinkingLevel: level,
      });
      expect(
        getGeminiThinkingConfig("gemini-2.5-flash", undefined, effort),
      ).toEqual({
        includeThoughts: effort !== "off",
        thinkingBudget: budget,
      });
      expect(
        getVertexThinkingOptions("gemini-3-flash-preview", undefined, effort),
      ).toEqual({ thinkingLevel: vertexLevel });
      expect(
        getVertexThinkingOptions("gemini-2.5-flash", undefined, effort),
      ).toEqual({ thinkingBudget: budget });
    },
  );

  it("keeps the baseline for default and invalid efforts", () => {
    expect(
      getGeminiThinkingConfig("gemini-3.1-pro", undefined, "default"),
    ).toEqual({ includeThoughts: true });
    expect(
      getGeminiThinkingConfig("gemini-3-pro", undefined, "medium"),
    ).toEqual({ includeThoughts: true });
    expect(getGeminiThinkingConfig("gemini-2.5-pro", undefined, "off")).toEqual(
      { includeThoughts: true, thinkingBudget: -1 },
    );
    expect(
      getVertexThinkingOptions("gemini-3.1-pro", undefined, "xhigh"),
    ).toEqual({});
    expect(getVertexThinkingOptions("gemini-2.5-pro", undefined, "on")).toEqual(
      { thinkingBudget: -1 },
    );
    expect(getVertexThinkingOptions("gemini-2.5-pro", false, "low")).toEqual(
      {},
    );
  });
});
