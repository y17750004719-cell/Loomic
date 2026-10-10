import { z } from "zod";

export const errorCodeValues = [
  "invalid_request",
  "run_not_found",
  "run_conflict",
  "run_failed",
  "tool_failed",
] as const;

export const errorCodeSchema = z.enum(errorCodeValues);

export const loomicErrorSchema = z.object({
  code: errorCodeSchema,
  message: z.string().min(1),
  details: z.record(z.string(), z.unknown()).optional(),
});

export type LoomicErrorCode = z.infer<typeof errorCodeSchema>;
export type LoomicError = z.infer<typeof loomicErrorSchema>;

export const DEFAULT_RUN_FAILED_MESSAGE = "处理过程中遇到问题，请重试。";

/**
 * Convert untrusted error payloads at the client/server event boundary into a
 * serializable error that always satisfies the shared contract.
 */
export function normalizeLoomicError(
  value: unknown,
  fallback = DEFAULT_RUN_FAILED_MESSAGE,
): LoomicError {
  const normalizedFallback = fallback.trim() || DEFAULT_RUN_FAILED_MESSAGE;
  if (value instanceof Error) {
    const message = value.message.trim();
    return {
      code: "run_failed",
      message: message || normalizedFallback,
    };
  }

  if (typeof value !== "object" || value === null) {
    return { code: "run_failed", message: normalizedFallback };
  }

  const record = value as Record<string, unknown>;
  const codeResult = errorCodeSchema.safeParse(record.code);
  const message =
    typeof record.message === "string" ? record.message.trim() : "";

  if (!codeResult.success || !message) {
    return { code: "run_failed", message: normalizedFallback };
  }

  const normalized: LoomicError = {
    code: codeResult.data,
    message,
  };
  const detailsResult = z
    .record(z.string(), z.unknown())
    .safeParse(record.details);
  if (detailsResult.success) {
    normalized.details = detailsResult.data;
  }
  return normalized;
}
