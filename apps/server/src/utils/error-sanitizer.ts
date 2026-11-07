/**
 * Sanitize error messages before sending to the frontend.
 * Logs redacted error detail server-side, returns user-friendly message.
 */

import { structuredLogger } from "./structured-logger.js";

const PROVIDER_PATTERN =
  /google|vertex|openai|replicate|langchain|gaxios|undici|fetch failed/i;
const DB_PATTERN =
  /supabase|postgres|pgmq|database|relation|column|constraint/i;
const AUTH_PATTERN =
  /jwt|token|unauthorized|forbidden|credential|service.account/i;
const INFRA_PATTERN =
  /econnrefused|econnreset|etimedout|dns|socket|tls|certificate/i;

/** Stable diagnostics without exposing provider messages or changing the wire error codes. */
export function classifyRunError(
  error: unknown,
): "network" | "provider_5xx" | "timeout" | "aborted" | "run_failed" {
  const seen = new Set<unknown>();
  let network = false;
  let current = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const item = current as {
      name?: unknown;
      code?: unknown;
      message?: unknown;
      status?: unknown;
      response?: { status?: unknown };
      details?: { errorCode?: unknown };
      cause?: unknown;
    };
    const code = item.details?.errorCode;
    if (
      code === "network" ||
      code === "provider_5xx" ||
      code === "timeout" ||
      code === "aborted"
    )
      return code;
    const label = `${item.name ?? ""} ${item.code ?? ""} ${item.message ?? ""}`;
    if (/timeout|timed.?out|ETIMEDOUT/i.test(label)) return "timeout";
    if (/AbortError|aborted|cancelled|canceled/i.test(label)) return "aborted";
    if (
      /^5\d\d$/.test(String(item.status ?? item.response?.status)) ||
      /\bHTTP\s*5\d\d\b/i.test(label)
    )
      return "provider_5xx";
    if (
      /fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|UND_ERR_SOCKET|network|dns|socket|tls|certificate/i.test(
        label,
      )
    )
      network = true;
    current = item.cause;
  }
  return network ? "network" : "run_failed";
}

export function redactProviderDetail(raw: string): string {
  return raw
    .replace(
      /(["']?(?:api[_-]?key|(?:access[_-]?)?token|secret|authorization)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,}]+)/gi,
      "$1[redacted]",
    )
    .replace(/Bearer\s+[^\s,}]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sk-[a-z0-9_-]{12,}|AIza[a-z0-9_-]{20,})\b/gi, "[redacted]")
    .replace(/https?:\/\/[^\s\])}]+/gi, "供应商接口")
    .replace(/\s+/g, " ")
    .trim();
}

function providerErrorMessage(raw: string): string | undefined {
  const detail = redactProviderDetail(raw);
  const status =
    detail.match(/\bHTTP\s*(\d{3})\b|\b(4\d{2}|5\d{2})\b/i)?.[1] ??
    detail.match(/\b(4\d{2}|5\d{2})\b/)?.[1];
  const isDeepSeekWebTool = /DeepSeek (?:Search|Fetch) failed:/i.test(raw);

  if (isDeepSeekWebTool) {
    if (/DeepSeek Fetch failed:.*HTTP 404.*failed to fetch URL/i.test(raw)) {
      return "DeepSeek 网页抓取失败（HTTP 404）：目标页面可能无法访问、被网站拦截，或没有可提取的正文。";
    }
    if (/DeepSeek Fetch failed:.*HTTP 403/i.test(raw)) {
      return "DeepSeek 拒绝抓取该网页（HTTP 403），可能触发了目标网站安全策略。";
    }
    if (status === "402") {
      return "DeepSeek Search/Fetch 账户余额不足（HTTP 402），请检查 API 账户余额。";
    }
    if (status === "429") {
      return "DeepSeek Search/Fetch 请求过于频繁（HTTP 429），请稍后重试。";
    }
    if (
      status === "408" ||
      status === "504" ||
      /Request timed out|timed out/i.test(raw)
    ) {
      return "DeepSeek Search/Fetch 请求超时，请检查网络或代理后重试。";
    }
    if (status && /^5\d\d$/.test(status)) {
      return `DeepSeek Search/Fetch 服务暂时异常（HTTP ${status}），请稍后重试。`;
    }
    if (/Network error while calling DeepSeek API/i.test(raw)) {
      return "连接 DeepSeek Search/Fetch 失败，请检查网络或代理设置。";
    }
    if (/DeepSeek API returned an invalid response/i.test(raw)) {
      return "DeepSeek Search/Fetch 返回了不兼容的响应格式，详细字段信息已记录在服务端日志中。";
    }
  }

  if (
    status === "401" ||
    status === "403" ||
    /unauthorized|invalid.*key|forbidden/i.test(detail)
  ) {
    return "供应商认证失败（HTTP 401/403），请检查对应分组 API Key。";
  }
  if (status === "404" || /not found|does not exist|endpoint/i.test(detail)) {
    return "供应商接口路径不存在（HTTP 404），请检查该连接是否需要 /v1 或 /v1beta。";
  }
  if (
    /requires\s+responses\s+for\s+tool\s+calls|only\s+supports\s+chat\s+completions|responses.*tool.*(not supported|unsupported)|tool calls?.*responses/i.test(
      detail,
    )
  ) {
    return "当前供应商 Key 或分组不支持 Responses 工具调用，请联系供应商切换到支持 Responses 的路由。";
  }
  if (
    /model .*not supported|model .*not found|unknown model|模型.*(支持|存在)|not available in this group/i.test(
      detail,
    )
  ) {
    return `供应商未在当前 API 分组开放所选模型：${detail.slice(0, 180)}`;
  }
  if (status && /^4\d\d$/.test(status)) {
    return `供应商请求被拒绝（HTTP ${status}）：${detail.slice(0, 180)}`;
  }
  return undefined;
}

export function sanitizeErrorForClient(error: unknown): string {
  if (error instanceof Error && error.name === "ContextBudgetError")
    return error.message;
  const raw = error instanceof Error ? error.message : String(error);

  // Keep diagnostic detail without exposing provider credentials.
  structuredLogger.error("provider_error", {
    error: redactProviderDetail(raw),
  });
  if (error instanceof Error) {
    // Log nested cause chain (LangChain wraps errors multiple levels deep)
    let cause: unknown = error.cause;
    while (cause) {
      const causeRecord =
        typeof cause === "object" && cause !== null
          ? (cause as { message?: unknown; cause?: unknown })
          : undefined;
      structuredLogger.error("provider_error_cause", {
        error: redactProviderDetail(String(causeRecord?.message ?? cause)),
      });
      cause = causeRecord?.cause;
    }
    // Log response details if present (Google API errors attach response/details)
    const errorDetails = error as Error & {
      response?: { status?: unknown; data?: unknown; body?: unknown };
      details?: unknown;
    };
    if (errorDetails.response) {
      structuredLogger.error("provider_error_response", {
        status: errorDetails.response.status,
        data: redactProviderDetail(
          JSON.stringify(
            errorDetails.response.data ?? errorDetails.response.body ?? "",
          ).substring(0, 2000),
        ),
      });
    }
    if (errorDetails.details) {
      structuredLogger.error("provider_error_details", {
        details: redactProviderDetail(
          JSON.stringify(errorDetails.details).substring(0, 2000),
        ),
      });
    }
    if (error.stack) {
      structuredLogger.error("provider_error_stack", {
        stack: redactProviderDetail(error.stack),
      });
    }
  }

  // Keep actionable provider status/model errors while removing credentials.
  const providerDetail = providerErrorMessage(raw);
  if (providerDetail) return providerDetail;

  // Map to user-friendly messages
  if (PROVIDER_PATTERN.test(raw)) {
    return "AI 服务暂时不可用，请稍后重试。";
  }
  if (DB_PATTERN.test(raw)) {
    return "数据服务异常，请稍后重试。";
  }
  if (AUTH_PATTERN.test(raw)) {
    return "认证失败，请刷新页面重新登录。";
  }
  if (INFRA_PATTERN.test(raw)) {
    return "网络连接异常，请检查网络后重试。";
  }
  if (raw.includes("abort") || raw.includes("cancel")) {
    return "请求已取消。";
  }
  if (raw.length > 100) {
    // Long messages are likely stack traces or JSON errors
    return "请求处理失败，请重试。";
  }

  // Short, non-technical messages can pass through
  return "请求处理失败，请重试。";
}
