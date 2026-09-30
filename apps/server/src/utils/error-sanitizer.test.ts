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
});
