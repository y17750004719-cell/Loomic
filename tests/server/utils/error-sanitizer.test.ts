import { afterEach, describe, expect, it, vi } from "vitest";

import {
  classifyRunError,
  sanitizeErrorForClient,
} from "../../../apps/server/src/utils/error-sanitizer.js";
import { structuredLogger } from "../../../apps/server/src/utils/structured-logger.js";

describe("sanitizeErrorForClient", () => {
  afterEach(() => vi.restoreAllMocks());

  it("explains an upstream 404 without exposing the endpoint", () => {
    vi.spyOn(structuredLogger, "error").mockImplementation(() => {});

    const message = sanitizeErrorForClient(
      new Error(
        "OpenAI API error: HTTP 404 from https://api.change2pro.com/v1/responses",
      ),
    );

    expect(message).toContain("HTTP 404");
    expect(message).toContain("/v1");
    expect(message).not.toContain("api.change2pro.com");
  });

  it.each([
    [
      "DeepSeek Fetch failed: DeepSeek API request failed (HTTP 404): failed to fetch URL",
      "网页抓取失败",
    ],
    [
      "DeepSeek Fetch failed: DeepSeek API request failed (HTTP 403): blocked by security policy",
      "拒绝抓取该网页",
    ],
    [
      "DeepSeek Search failed: DeepSeek API request failed (HTTP 402): insufficient balance",
      "余额不足",
    ],
    [
      "DeepSeek Search failed: DeepSeek API request failed (HTTP 429): rate limit exceeded",
      "请求过于频繁",
    ],
    [
      "DeepSeek Fetch failed: DeepSeek API request failed (HTTP 504): downstream timeout",
      "请求超时",
    ],
    [
      "DeepSeek Search failed: DeepSeek API request failed (HTTP 500): internal error",
      "服务暂时异常",
    ],
    [
      "DeepSeek Search failed: DeepSeek API returned an invalid response.",
      "不兼容的响应格式",
    ],
    [
      "DeepSeek Search failed: Network error while calling DeepSeek API.",
      "网络或代理",
    ],
    ["DeepSeek Fetch failed: Request timed out after 30 seconds.", "请求超时"],
  ])("explains DeepSeek web tool errors: %s", (raw, expected) => {
    const log = vi
      .spyOn(structuredLogger, "error")
      .mockImplementation(() => {});
    const secret = "sk-0123456789abcdef0123456789abcdef";

    const message = sanitizeErrorForClient(
      new Error(`${raw} https://provider.test/page api_key=${secret}`),
    );

    expect(message).toContain(expected);
    expect(message).not.toContain("/v1");
    expect(message).not.toContain("provider.test");
    expect(message).not.toContain(secret);
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
  });

  it.each([
    [
      "DeepSeek Search failed: DeepSeek API request failed (HTTP 404): endpoint not found",
      "接口路径不存在",
    ],
    [
      "DeepSeek Fetch failed: DeepSeek API request failed (HTTP 401): invalid key",
      "认证失败",
    ],
  ])(
    "preserves endpoint and authentication diagnostics: %s",
    (raw, expected) => {
      vi.spyOn(structuredLogger, "error").mockImplementation(() => {});

      expect(sanitizeErrorForClient(new Error(raw))).toContain(expected);
    },
  );

  it("redacts assigned and standalone credentials in logs and responses", () => {
    const log = vi
      .spyOn(structuredLogger, "error")
      .mockImplementation(() => {});
    const secret = "sk-0123456789abcdef0123456789abcdef";

    const message = sanitizeErrorForClient(
      new Error(`OpenAI unauthorized api_key=${secret} ${secret}`),
    );
    const logged = JSON.stringify(log.mock.calls);

    expect(message).toContain("认证失败");
    expect(message).not.toContain(secret);
    expect(logged).not.toContain(secret);
  });

  it("explains a Responses tool capability mismatch without suggesting a retry", () => {
    vi.spyOn(structuredLogger, "error").mockImplementation(() => {});

    const message = sanitizeErrorForClient(
      new Error(
        "HTTP 400: gpt-6.1-sol requires Responses for tool calls; this account only supports Chat Completions",
      ),
    );

    expect(message).toContain("不支持 Responses 工具调用");
    expect(message).toContain("切换到支持 Responses 的路由");
  });

  it("redacts quoted JSON credentials in nested response details", () => {
    const log = vi
      .spyOn(structuredLogger, "error")
      .mockImplementation(() => {});
    const error = Object.assign(new Error("OpenAI HTTP 400"), {
      response: {
        status: 400,
        data: {
          api_key: "vendor-key-123",
          token: "vendor-token-456",
          secret: "vendor-secret-789",
          authorization: "Bearer vendor-auth-012",
          url: "https://provider.test/v1/responses?key=vendor-key-123",
        },
      },
    });

    sanitizeErrorForClient(error);
    const logged = JSON.stringify(log.mock.calls);
    for (const value of Object.values(error.response.data)) {
      expect(logged).not.toContain(value);
    }
    expect(logged).not.toContain("provider.test");
  });
});

describe("classifyRunError", () => {
  it.each([
    [
      new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }),
      "network",
    ],
    [
      new TypeError("fetch failed", {
        cause: { code: "UND_ERR_CONNECT_TIMEOUT" },
      }),
      "timeout",
    ],
    [
      new Error("wrapped", { cause: { response: { status: 503 } } }),
      "provider_5xx",
    ],
    [new Error("OpenAI HTTP 502"), "provider_5xx"],
    [new DOMException("operation aborted", "AbortError"), "aborted"],
    [
      { message: "safe client message", details: { errorCode: "timeout" } },
      "timeout",
    ],
    [{ status: 401 }, "run_failed"],
    [null, "run_failed"],
  ])("classifies %s as %s", (error, code) => {
    expect(classifyRunError(error)).toBe(code);
  });

  it("stops at a cyclic cause instead of hanging", () => {
    const error = new Error("unknown error");
    error.cause = error;
    expect(classifyRunError(error)).toBe("run_failed");
  });
});
