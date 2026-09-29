/**
 * Convert an upstream/application error into useful UI text without exposing
 * credentials or endpoint details.
 */
export function sanitizeErrorMessage(
  error: unknown,
  fallback = "请求失败，请重试。",
): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : error && typeof error === "object" && "message" in error
          ? String((error as { message?: unknown }).message ?? "")
          : "";

  const message = raw
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[上游接口]")
    .replace(/\b(?:sk-[a-z0-9_-]+|AIza[a-z0-9_-]+)\b/gi, "[密钥已隐藏]")
    .replace(/\bBearer\s+[a-z0-9._-]+/gi, "Bearer [令牌已隐藏]")
    .trim();

  if (!message) return fallback;
  return message.length > 240 ? `${message.slice(0, 237)}...` : message;
}
