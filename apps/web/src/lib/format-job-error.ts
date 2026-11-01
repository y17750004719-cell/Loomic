import { sanitizeErrorMessage } from "./error-message";

const ERROR_LABELS: Record<string, string> = {
  api_error: "供应商服务异常",
  provider_error: "供应商服务异常",
  timeout_error: "请求超时",
  validation_error: "参数验证失败",
  quota_exceeded: "配额已用尽",
  content_policy_violation: "内容被供应商限制",
};

export function formatJobError(
  errorCode: string | null,
  errorMessage: string | null,
): string {
  if (/HTTP\s*451\b/i.test(errorMessage ?? "")) {
    return "上游供应商拒绝了此请求（HTTP 451），请修改提示词或稍后重试。";
  }
  const label = errorCode ? ERROR_LABELS[errorCode] : undefined;
  const detail = sanitizeErrorMessage(errorMessage, "");
  return label && detail
    ? `${label}：${detail}`
    : detail || label || "生成失败，请重试。";
}
