import { describe, expect, it } from "vitest";
import { formatJobError } from "../src/lib/format-job-error";

describe("formatJobError", () => {
  it("prioritizes the upstream HTTP 451 reason over the generic error code", () => {
    expect(
      formatJobError(
        "provider_error",
        "Gemini API error (HTTP 451): INVALID_ARGUMENT",
      ),
    ).toBe("上游供应商拒绝了此请求（HTTP 451），请修改提示词或稍后重试。");
  });

  it.each([
    [null, null, "生成失败，请重试。"],
    ["unknown", "  ", "生成失败，请重试。"],
    ["quota_exceeded", null, "配额已用尽"],
    ["validation_error", "missing prompt", "参数验证失败：missing prompt"],
    [null, "download failed", "download failed"],
  ])("formats %s / %s", (code, message, expected) => {
    expect(formatJobError(code, message)).toBe(expected);
  });

  it("redacts credentials and endpoint details from supplier errors", () => {
    const message = formatJobError(
      "api_error",
      "POST https://private.example/api failed with sk-secret-key Bearer token123",
    );
    expect(message).toContain("供应商服务异常");
    expect(message).not.toMatch(/private\.example|sk-secret-key|token123/);
  });
});
