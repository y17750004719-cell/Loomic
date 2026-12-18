import { ChatOpenAICompletions } from "@langchain/openai";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createZhenzhenChatModel } from "../../../addons/zhenzhen/server/chat-adapter.js";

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

describe("ZHENZHEN chat", () => {
  it("preserves native model IDs, image inputs, streamed text and tool-call arguments", async () => {
    const nativeModel = "deepseek/deepseek-v4.1-flash";
    const deltas = [
      { content: "Searching", role: "assistant" },
      {
        tool_calls: [
          {
            index: 0,
            id: "call-1",
            type: "function",
            function: { name: "lookup", arguments: '{"query":' },
          },
        ],
      },
      { tool_calls: [{ index: 0, function: { arguments: '"cats"}' } }] },
    ];
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(
          `${deltas.map((delta) => `data: ${JSON.stringify({ id: "completion-1", model: nativeModel, object: "chat.completion.chunk", created: 1, choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`).join("")}data: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const model = createZhenzhenChatModel({
      apiKey: "test-key",
      modelName: nativeModel,
      maxTokens: 2048,
      fetchImpl,
    });
    const bound = model.bindTools([
      {
        name: "lookup",
        description: "Search",
        schema: z.object({ query: z.string() }),
      },
    ]);
    const image = "data:image/png;base64,aW1hZ2U=";
    const chunks = await bound.stream([
      {
        role: "user",
        content: [
          { type: "text", text: "Find this" },
          { type: "image_url", image_url: { url: image } },
        ],
      },
    ]);
    let result: Awaited<ReturnType<typeof chunks.next>>["value"] | undefined;
    for await (const chunk of chunks)
      result = result ? result.concat(chunk) : chunk;
    expect(result?.content).toBe("Searching");
    expect(result?.tool_calls).toMatchObject([
      { id: "call-1", name: "lookup", args: { query: "cats" } },
    ]);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(
      "https://api.seedance.nz/v1/chat/completions",
    );
    const request = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(request).toMatchObject({ model: nativeModel, stream: true });
    expect(request.messages[0].content).toContainEqual({
      type: "image_url",
      image_url: { url: image },
    });
    expect(request.tools[0].function.name).toBe("lookup");
  });
});
