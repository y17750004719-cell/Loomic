import type { ChatOpenAIResponses } from "@langchain/openai";
import { StateBackend } from "deepagents";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createLoomicDeepAgent,
  createStreamingChatModel,
} from "../../../apps/server/src/agent/deep-agent.js";
import { createResponsesFetch } from "../../../apps/server/src/agent/responses-fetch.js";
import { adaptDeepAgentStream } from "../../../apps/server/src/agent/stream-adapter.js";
import { loadServerEnv } from "../../../apps/server/src/config/env.js";
import { sanitizeErrorForClient } from "../../../apps/server/src/utils/error-sanitizer.js";
import { structuredLogger } from "../../../apps/server/src/utils/structured-logger.js";

const options = {
  connectionId: "chat-responses",
  model: "gpt-6.1-sol",
  retryDelayMs: 0,
};
const url = "https://provider.test/v1/responses";
const mismatch =
  "gpt-6.1-sol requires Responses for tool calls; this account only supports Chat Completions";

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json", "x-request-id": "req-test" },
  });
}
function sseResponse(text: string, byteChunks = false) {
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        if (byteChunks) {
          for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        } else controller.enqueue(bytes);
        controller.close();
      },
    }),
    {
      headers: {
        "content-type": "text/event-stream",
        "x-request-id": "req-sse",
      },
    },
  );
}
function failingResponse(prefix = "") {
  const error = new TypeError("network interrupted");
  let first = true;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (prefix && first) {
          first = false;
          controller.enqueue(new TextEncoder().encode(prefix));
        } else controller.error(error);
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );
}
function sse(events: unknown[], newline = "\n") {
  return events
    .map((event) => {
      const type = (event as { type: string }).type;
      return `event: ${type}${newline}data: ${JSON.stringify(event)}${newline}${newline}`;
    })
    .join("");
}
function responsePayload(annotations?: unknown) {
  return {
    id: "resp-test",
    object: "response",
    model: options.model,
    status: "completed",
    created_at: 1,
    output: [
      {
        id: "msg-test",
        type: "message",
        role: "assistant",
        status: "completed",
        content: [
          {
            type: "output_text",
            text: "hello",
            ...(annotations !== undefined ? { annotations } : {}),
          },
        ],
      },
      {
        id: "fc-test",
        type: "function_call",
        name: "generate_image",
        call_id: "call-test",
        arguments: '{"prompt":"blue shapes"}',
        status: "completed",
      },
    ],
    usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 },
  };
}
function streamingFixture(annotations?: unknown) {
  const response = responsePayload(annotations);
  return sse([
    {
      type: "response.created",
      response: { ...response, status: "in_progress", output: [] },
    },
    {
      type: "response.output_item.added",
      output_index: 0,
      item: response.output[0],
    },
    {
      type: "response.output_text.delta",
      content_index: 0,
      output_index: 0,
      delta: "hello",
    },
    {
      type: "response.output_item.added",
      output_index: 1,
      item: { ...response.output[1], arguments: "" },
    },
    {
      type: "response.function_call_arguments.delta",
      output_index: 1,
      delta: '{"prompt":"blue shapes"}',
    },
    { type: "response.completed", response },
  ]);
}
beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(structuredLogger, "warn").mockImplementation(() => {});
  vi.spyOn(structuredLogger, "info").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Responses compatibility fetch", () => {
  it.each([
    undefined,
    [
      {
        type: "url_citation",
        url: "https://citation.test",
        title: "source",
        start_index: 0,
        end_index: 5,
      },
    ],
    null,
  ])(
    "only fills absent annotations, preserving existing value %j",
    async (annotations) => {
      const payload = responsePayload(annotations);
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse(payload));
      const result = await createResponsesFetch({ ...options, fetchImpl })(url);
      expect(await result.json()).toEqual(
        responsePayload(annotations === undefined ? [] : annotations),
      );
    },
  );
  it.each(["\n", "\r\n", "\r"])(
    "handles fragmented UTF-8 SSE with %j line endings and multiline data",
    async (newline) => {
      const frame = [
        ": heartbeat",
        "id: event-1",
        "event: response.content_part.done",
        'data: {"type":"response.content_part.done",',
        'data: "part":{"type":"output_text","text":"\u4e2d\u6587"}}',
        "",
        "",
      ].join(newline);
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(sseResponse(frame, true));
      const result = await createResponsesFetch({ ...options, fetchImpl })(url);
      const text = await result.text();
      expect(text).toContain('"text":"\u4e2d\u6587","annotations":[]');
      expect(text).toContain(": heartbeat");
      expect(text).toContain("id: event-1");
      expect(text).toContain("event: response.content_part.done");
    },
  );
  it("streams an event before the upstream closes", async () => {
    let source: ReadableStreamDefaultController<Uint8Array> | undefined;
    const event = sse([{ type: "response.created" }]);
    const upstream = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          source = controller;
          controller.enqueue(new TextEncoder().encode(event));
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(upstream);
    const result = await createResponsesFetch({ ...options, fetchImpl })(url);
    const reader = result.body?.getReader();
    expect(reader).toBeDefined();
    expect(new TextDecoder().decode((await reader?.read())?.value)).toBe(event);
    source?.close();
    expect((await reader?.read())?.done).toBe(true);
  });
  it("passes non-JSON data, [DONE], and HTTP errors through unchanged", async () => {
    const frames = "event: error\ndata: not-json\n\ndata: [DONE]\n\n";
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(sseResponse(frames));
    expect(
      await (await createResponsesFetch({ ...options, fetchImpl })(url)).text(),
    ).toBe(frames);
    const html = new Response("<html>failure</html>", {
      headers: { "content-type": "text/html" },
    });
    fetchImpl.mockResolvedValue(html);
    expect(await createResponsesFetch({ ...options, fetchImpl })(url)).toBe(
      html,
    );
    const failed = jsonResponse({ error: { message: mismatch } }, 400);
    fetchImpl.mockResolvedValue(failed);
    expect(await createResponsesFetch({ ...options, fetchImpl })(url)).toBe(
      failed,
    );
  });
  it("preserves response.failed and then fails the stream without retrying", async () => {
    const frame = sse([
      {
        type: "response.failed",
        response: { status: "failed", error: { message: mismatch } },
      },
    ]);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(sseResponse(frame));
    const result = await createResponsesFetch({ ...options, fetchImpl })(url);
    const reader = result.body?.getReader();
    expect(new TextDecoder().decode((await reader?.read())?.value)).toBe(frame);
    await expect(reader?.read()).rejects.toThrow(mismatch);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it.each([408, 429, 500, 503, 599])(
    "retries HTTP %i at most once and cancels the discarded body",
    async (status) => {
      const failed = jsonResponse({ error: "transient" }, status);
      const cancel = vi.spyOn(failed.body as ReadableStream, "cancel");
      const final = jsonResponse({ error: "still failed" }, status);
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(failed)
        .mockResolvedValueOnce(final);
      expect(await createResponsesFetch({ ...options, fetchImpl })(url)).toBe(
        final,
      );
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(cancel).toHaveBeenCalledOnce();
    },
  );
  it("retries network failure only once", async () => {
    const error = new TypeError("fetch failed");
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(error);
    await expect(
      createResponsesFetch({ ...options, fetchImpl })(url),
    ).rejects.toBe(error);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("preserves a retry's 400 when the stream fails before any event", async () => {
    const final = jsonResponse({ error: { message: mismatch } }, 400);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(failingResponse())
      .mockResolvedValueOnce(final);
    expect(await createResponsesFetch({ ...options, fetchImpl })(url)).toBe(
      final,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("retries before the first data event, including a partial event or heartbeat", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        failingResponse(': heartbeat\n\ndata: {"type":"response.cre'),
      )
      .mockResolvedValueOnce(sseResponse(streamingFixture()));
    const result = await createResponsesFetch({ ...options, fetchImpl })(url);
    expect(await result.text()).toContain('"annotations":[]');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("does not retry an interruption after a tool event", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      failingResponse(
        sse([
          {
            type: "response.output_item.added",
            item: { type: "function_call", name: "generate_image" },
          },
        ]),
      ),
    );
    const result = await createResponsesFetch({ ...options, fetchImpl })(url);
    await expect(result.text()).rejects.toThrow("network interrupted");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("does not retry aborts or other local errors", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("local configuration invalid"));
    await expect(
      createResponsesFetch({ ...options, fetchImpl })(url),
    ).rejects.toThrow("configuration");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    fetchImpl.mockClear();
    const signal = AbortSignal.abort();
    await expect(
      createResponsesFetch({ ...options, fetchImpl })(url, { signal }),
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("does not retry TypeError caused by invalid request parameters", async () => {
    const error = new TypeError(
      "Request cannot be constructed with an invalid URL",
    );
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(error);
    await expect(
      createResponsesFetch({ ...options, fetchImpl })(url),
    ).rejects.toBe(error);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
  it("cancels the upstream when the consumer cancels", async () => {
    const cancel = vi.fn();
    const upstream = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(sse([{ type: "response.created" }])),
          );
        },
        cancel,
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(upstream);
    const result = await createResponsesFetch({ ...options, fetchImpl })(url);
    await result.body?.cancel();
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("cancels a pending upstream read after the first event", async () => {
    const cancel = vi.fn();
    let onRead: () => void = () => {};
    const pendingRead = new Promise<void>((resolve) => {
      onRead = resolve;
    });
    const upstream = new Response(
      new ReadableStream<Uint8Array>(
        {
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(sse([{ type: "response.created" }])),
            );
          },
          pull() {
            onRead();
          },
          cancel,
        },
        { highWaterMark: 0 },
      ),
      { headers: { "content-type": "text/event-stream" } },
    );
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(upstream);
    const result = await createResponsesFetch({ ...options, fetchImpl })(url);
    const reader = result.body?.getReader();
    await reader?.read();
    const next = reader?.read();
    await pendingRead;
    await reader?.cancel();
    expect(await next).toEqual({ value: undefined, done: true });
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
  it("logs model, protocol, connection, status and request ID without keys or URLs", async () => {
    const failed = jsonResponse(
      { error: { message: `${mismatch} api_key=sk-0123456789abcdef` } },
      400,
    );
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(failed);
    await createResponsesFetch({ ...options, fetchImpl })(`${url}?key=secret`, {
      headers: { Authorization: "Bearer sk-0123456789abcdef" },
    });
    expect(structuredLogger.warn).toHaveBeenCalledWith(
      "responses_upstream_request_failed",
      {
        model: options.model,
        protocol: "responses",
        connectionId: options.connectionId,
        status: 400,
        requestId: "req-test",
        attempt: 0,
      },
    );
    const logged = JSON.stringify(vi.mocked(structuredLogger.warn).mock.calls);
    expect(logged).not.toContain("sk-0123456789abcdef");
    expect(logged).not.toContain("provider.test");
  });
});

function productionEnv() {
  return loadServerEnv(
    {},
    {
      LOOMIC_PROVIDER_CHANGE2PRO_ENABLED: "true",
      LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL: "https://provider.test/v1",
      LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_API_KEY: "test-key",
      LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_BASE_URL:
        "https://provider.test/v1",
      LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_MODELS: "gpt-6.1-sol",
    },
  );
}
function productionModel() {
  return createStreamingChatModel(
    "change2pro/responses:gpt-6.1-sol",
    productionEnv(),
  ) as ChatOpenAIResponses;
}

describe("configured chat model categories", () => {
  it.each(["responses", "chat-completions", "openai-image", "gemini"] as const)(
    "routes chat models independently of API capability on %s",
    (protocol) => {
      const env = loadServerEnv(
        {
          providerConnections: [
            {
              providerId: "mixed",
              connectionId: "all",
              protocol,
              baseUrl: "https://provider.test/v1",
              apiKey: "key",
              capabilities: ["image"],
              models: ["gpt-4", "dall-e-3"],
              enabled: true,
            },
          ],
        },
        {},
      );
      expect(() =>
        createStreamingChatModel("mixed/all:gpt-4", env),
      ).not.toThrow();
      expect(() =>
        createStreamingChatModel("mixed/all:dall-e-3", env),
      ).toThrow();
    },
  );
});

describe("LangChain Responses integration", () => {
  it.each([undefined, []])(
    "parses streaming text and tool arguments with annotations %j",
    async (annotations) => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(sseResponse(streamingFixture(annotations), true));
      vi.stubGlobal("fetch", fetchImpl);
      const model = productionModel();
      const result = await model
        .bindTools([
          {
            type: "function",
            function: {
              name: "generate_image",
              parameters: {
                type: "object",
                properties: { prompt: { type: "string" } },
                required: ["prompt"],
              },
            },
          },
        ])
        .invoke("draw blue shapes");
      expect(result.text).toBe("hello");
      expect(result.tool_calls).toEqual([
        {
          name: "generate_image",
          id: "call-test",
          args: { prompt: "blue shapes" },
          type: "tool_call",
        },
      ]);
      const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
      expect(body.tools[0].name).toBe("generate_image");
      expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("/v1/responses");
    },
  );
  it("parses non-streaming JSON with missing annotations", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(responsePayload())),
    );
    const model = productionModel();
    model.streaming = false;
    const result = await model.invoke("draw blue shapes");
    expect(result.text).toBe("hello");
    expect(result.tool_calls?.[0]?.args).toEqual({ prompt: "blue shapes" });
  });
  it.each([400, 429, 503])(
    "disables LangChain and SDK extra retries for HTTP %i",
    async (status) => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockImplementation(async () =>
          jsonResponse({ error: { message: mismatch } }, status),
        );
      vi.stubGlobal("fetch", fetchImpl);
      await expect(
        productionModel().invoke("draw blue shapes"),
      ).rejects.toThrow();
      expect(fetchImpl).toHaveBeenCalledTimes(status === 400 ? 1 : 2);
    },
  );
  it("propagates response.failed to run.failed with an actionable client message", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      sseResponse(
        sse([
          {
            type: "response.created",
            response: { id: "resp-test", model: options.model },
          },
          {
            type: "response.failed",
            response: { status: "failed", error: { message: mismatch } },
          },
        ]),
      ),
    );
    vi.stubGlobal("fetch", fetchImpl);
    const model = productionModel();
    const stream = model.streamEvents("draw blue shapes", { version: "v2" });
    const events = [];
    for await (const event of adaptDeepAgentStream({
      runId: "run-test",
      sessionId: "session-test",
      conversationId: "canvas-test",
      stream,
    }))
      events.push(event);
    expect(events.at(-1)?.type).toBe("run.failed");
    expect(events.some((event) => event.type === "tool.started")).toBe(false);
    expect(events.some((event) => event.type === "run.completed")).toBe(false);
    const failed = events.at(-1);
    if (failed?.type === "run.failed") {
      expect(failed.error.message).toBe(
        sanitizeErrorForClient(new Error(mismatch)),
      );
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it.each(["HTTP 400", "response.failed"])(
    "never submits image jobs when the actual agent receives %s",
    async (failure) => {
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () =>
        failure === "HTTP 400"
          ? jsonResponse({ error: { message: mismatch } }, 400)
          : sseResponse(
              sse([
                {
                  type: "response.failed",
                  response: { status: "failed", error: { message: mismatch } },
                },
              ]),
            ),
      );
      vi.stubGlobal("fetch", fetchImpl);
      const submitImageJob = vi.fn();
      const agent = createLoomicDeepAgent({
        env: productionEnv(),
        model: "change2pro/responses:gpt-6.1-sol",
        backendResult: { factory: (runtime) => new StateBackend(runtime) },
        submitImageJob,
      });
      const stream = agent.streamEvents(
        { messages: [{ role: "user", content: "generate an image" }] },
        { version: "v2" },
      );
      const events = [];
      for await (const event of adaptDeepAgentStream({
        runId: "run-test",
        sessionId: "session-test",
        conversationId: "canvas-test",
        stream,
      }))
        events.push(event);
      expect(events.at(-1)?.type).toBe("run.failed");
      expect(events.some((event) => event.type === "tool.started")).toBe(false);
      expect(submitImageJob).not.toHaveBeenCalled();
      expect(fetchImpl).toHaveBeenCalledOnce();
    },
  );
});
