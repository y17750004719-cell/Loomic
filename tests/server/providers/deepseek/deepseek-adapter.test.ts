import { AIMessageChunk, HumanMessage } from "@langchain/core/messages";
import { ChatOpenAICompletions } from "@langchain/openai";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";

import {
  createDeepSeekChatModel,
  fetchDeepSeekModels,
} from "../../../../apps/server/src/providers/deepseek/deepseek-adapter.js";

describe("DeepSeek adapter", () => {
  it.each([
    ["default", undefined, undefined],
    ["off", "disabled", undefined],
    ["on", "enabled", undefined],
    ["low", "enabled", "low"],
    ["medium", "enabled", "medium"],
    ["high", "enabled", "high"],
    ["xhigh", "enabled", "xhigh"],
  ] as const)("serializes the %s effort", (thinkingEffort, type, effort) => {
    const model = createDeepSeekChatModel({
      apiKey: "test-key",
      modelName: "deepseek-v4-pro",
      maxTokens: 8192,
      thinkingEffort,
    });
    const params = model.invocationParams({});
    expect(Reflect.get(params, "thinking")).toEqual(
      type ? { type } : undefined,
    );
    expect(params.reasoning_effort).toBe(effort);
    expect(params).not.toHaveProperty("reasoning");
  });

  it.each([422, 429, 503])(
    "skips all retries for HTTP %i when configured",
    async (status) => {
      const fetchImpl = vi.fn<typeof fetch>(async () =>
        Response.json(
          { error: { message: "Provider refused the request" } },
          { status },
        ),
      );
      const model = createDeepSeekChatModel({
        apiKey: "secret",
        modelName: "deepseek-flash",
        maxTokens: 1024,
        maxRetries: 0,
        fetchImpl,
      });
      await expect(
        model.invoke([new HumanMessage("Hi")]),
      ).rejects.toMatchObject({ status });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    },
  );
  it("fetches and validates the official model catalog", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            data: [{ id: "deepseek-flash" }, { id: "deepseek-v4-pro" }],
          }),
          { headers: { "content-type": "application/json" } },
        ),
    );

    await expect(fetchDeepSeekModels("secret", fetchImpl)).resolves.toEqual({
      models: ["deepseek-flash", "deepseek-v4-pro"],
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://api.deepseek.com/models",
    );
    expect(
      new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).get("authorization"),
    ).toBe("Bearer secret");
  });

  it("retries a transient HTTP failure before streaming", async () => {
    const body = [
      {
        id: "chatcmpl-retry",
        object: "chat.completion.chunk",
        created: 1,
        model: "deepseek-flash",
        choices: [
          { index: 0, delta: { content: "Recovered" }, finish_reason: null },
        ],
      },
      {
        id: "chatcmpl-retry",
        object: "chat.completion.chunk",
        created: 1,
        model: "deepseek-flash",
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      },
    ];
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("temporarily unavailable", { status: 503 }),
      )
      .mockResolvedValueOnce(
        new Response(
          `${body.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        ),
      );
    const model = createDeepSeekChatModel({
      apiKey: "secret",
      modelName: "deepseek-flash",
      maxTokens: 1024,
      fetchImpl,
    });
    const streamed: string[] = [];

    for await (const chunk of await model.stream([new HumanMessage("Hi")])) {
      streamed.push(String(chunk.content));
    }

    expect(streamed.join(" ")).toContain("Recovered");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries a stream interruption before the first data event", async () => {
    const brokenResponse = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(": keep-alive\n\n"));
          controller.error(new TypeError("fetch failed: terminated"));
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
    const body = {
      id: "chatcmpl-retry",
      object: "chat.completion.chunk",
      created: 1,
      model: "deepseek-flash",
      choices: [
        { index: 0, delta: { content: "Recovered" }, finish_reason: null },
      ],
    };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(brokenResponse)
      .mockResolvedValueOnce(
        new Response(`data: ${JSON.stringify(body)}\n\ndata: [DONE]\n\n`, {
          headers: { "content-type": "text/event-stream" },
        }),
      );
    const model = createDeepSeekChatModel({
      apiKey: "secret",
      modelName: "deepseek-flash",
      maxTokens: 1024,
      fetchImpl,
    });
    const streamed: string[] = [];

    for await (const chunk of await model.stream([new HumanMessage("Hi")])) {
      streamed.push(String(chunk.content));
    }

    expect(streamed.join(" ")).toContain("Recovered");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("uses Chat Completions streaming and preserves tool calls", async () => {
    const chunks = [
      {
        id: "chatcmpl-test",
        object: "chat.completion.chunk",
        created: 1,
        model: "deepseek-flash",
        choices: [
          { index: 0, delta: { content: "Hello" }, finish_reason: null },
        ],
      },
      {
        id: "chatcmpl-test",
        object: "chat.completion.chunk",
        created: 1,
        model: "deepseek-flash",
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      },
    ];
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(
          `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const model = createDeepSeekChatModel({
      apiKey: "secret",
      modelName: "deepseek-flash",
      maxTokens: 1024,
      fetchImpl,
    });
    const streamed: string[] = [];
    for await (const chunk of await model.stream([new HumanMessage("Hi")])) {
      streamed.push(String(chunk.content));
    }
    expect(streamed.join("")).toBe("Hello");
    expect(new URL(String(fetchImpl.mock.calls[0]?.[0])).pathname).toBe(
      "/chat/completions",
    );

    const toolChunks = [
      {
        id: "chatcmpl-tool",
        object: "chat.completion.chunk",
        created: 1,
        model: "deepseek-flash",
        choices: [
          {
            index: 0,
            delta: {
              role: "assistant",
              tool_calls: [
                {
                  index: 0,
                  id: "call-1",
                  type: "function",
                  function: { name: "lookup", arguments: '{"query":' },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      },
      {
        id: "chatcmpl-tool",
        object: "chat.completion.chunk",
        created: 1,
        model: "deepseek-flash",
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [{ index: 0, function: { arguments: '"weather"}' } }],
            },
            finish_reason: null,
          },
        ],
      },
      {
        id: "chatcmpl-tool",
        object: "chat.completion.chunk",
        created: 1,
        model: "deepseek-flash",
        choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
      },
    ];
    const toolFetch = vi.fn<typeof fetch>(
      async () =>
        new Response(
          `${toolChunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const toolModel = createDeepSeekChatModel({
      apiKey: "secret",
      modelName: "deepseek-flash",
      maxTokens: 1024,
      fetchImpl: toolFetch,
    });
    const toolCallChunks: Array<{
      id?: string;
      name?: string;
      args?: string;
    }> = [];
    for await (const chunk of await toolModel
      .bindTools([
        {
          name: "lookup",
          description: "Look up a value",
          schema: z.object({ query: z.string() }),
        },
      ])
      .stream([new HumanMessage("Look up weather")])) {
      if (chunk instanceof AIMessageChunk) {
        toolCallChunks.push(...(chunk.tool_call_chunks ?? []));
      }
    }

    expect(toolCallChunks[0]).toMatchObject({ id: "call-1", name: "lookup" });
    expect(toolCallChunks.map((chunk) => chunk.args).join("")).toBe(
      '{"query":"weather"}',
    );
    expect(
      JSON.parse(String(toolFetch.mock.calls[0]?.[1]?.body)),
    ).toMatchObject({
      tools: [
        expect.objectContaining({
          function: expect.objectContaining({ name: "lookup" }),
        }),
      ],
    });
  });
});
