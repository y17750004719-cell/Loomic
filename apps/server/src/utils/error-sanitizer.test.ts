import { afterEach, describe, expect, it, vi } from "vitest";

import { sanitizeErrorForClient } from "./error-sanitizer.js";

describe("sanitizeErrorForClient", () => {
  afterEach(() => vi.restoreAllMocks());

  it("explains an upstream 404 without exposing the endpoint", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const message = sanitizeErrorForClient(
      new Error(
        "OpenAI API error: HTTP 404 from https://api.change2pro.com/v1/responses",
      ),
    );

    expect(message).toContain("HTTP 404");
    expect(message).toContain("/v1");
    expect(message).not.toContain("api.change2pro.com");
  });

  it("redacts assigned and standalone credentials in logs and responses", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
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
    vi.spyOn(console, "error").mockImplementation(() => {});

    const message = sanitizeErrorForClient(
      new Error(
        "HTTP 400: gpt-6.1-sol requires Responses for tool calls; this account only supports Chat Completions",
      ),
    );

    expect(message).toContain("不支持 Responses 工具调用");
    expect(message).toContain("切换到支持 Responses 的路由");
  });

  it("redacts quoted JSON credentials in nested response details", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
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
