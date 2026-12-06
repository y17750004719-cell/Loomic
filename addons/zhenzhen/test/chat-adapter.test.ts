import { ChatOpenAICompletions } from "@langchain/openai";
import { expect, it } from "vitest";
import { createZhenzhenChatModel } from "../server/chat-adapter.js";

it.each([
  ["default", undefined, undefined],
  ["off", "none", "disabled"],
  ["on", "medium", "enabled"],
  ["low", "low", "enabled"],
  ["medium", "medium", "enabled"],
  ["high", "high", "enabled"],
  ["xhigh", "xhigh", "enabled"],
] as const)(
  "serializes %s for a hosted DeepSeek alias",
  (thinkingEffort, reasoningEffort, type) => {
    const model = createZhenzhenChatModel({
      apiKey: "test-key",
      modelName: "deepseek/deepseek-v4.1-flash",
      maxTokens: 8192,
      thinkingEffort,
    });
    expect(model).toBeInstanceOf(ChatOpenAICompletions);
    const params = model.invocationParams({});
    expect(params.reasoning_effort).toBe(reasoningEffort);
    expect(Reflect.get(params, "thinking")).toEqual(
      type ? { type } : undefined,
    );
  },
);

it("uses only reasoning_effort for hosted OpenAI-compatible models other than DeepSeek", () => {
  const model = createZhenzhenChatModel({
    apiKey: "test-key",
    modelName: "openai/gpt-6.2-sol",
    maxTokens: 8192,
    thinkingEffort: "off",
  });
  const params = model.invocationParams({});
  expect(params.reasoning_effort).toBe("none");
  expect(params).not.toHaveProperty("thinking");
});
