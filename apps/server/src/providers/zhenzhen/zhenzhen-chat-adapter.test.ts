import { AIMessageChunk, HumanMessage } from "@langchain/core/messages";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createZhenzhenChatModel } from "./zhenzhen-chat-adapter.js";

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
    let result = new AIMessageChunk({ content: "" });
    for await (const chunk of await bound.stream([
      new HumanMessage({
        content: [
          { type: "text", text: "Find this" },
          { type: "image_url", image_url: { url: image } },
        ],
      }),
    ]))
      result = result.concat(chunk);
    expect(result.content).toBe("Searching");
    expect(result.tool_calls).toMatchObject([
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
