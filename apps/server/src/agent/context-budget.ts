import type { ResolvedContext } from "../config/model-profiles.js";
import { contextConfig } from "./context-manager.js";

export class ContextBudgetError extends Error {
  constructor(
    message = "上下文整理后仍超出当前模型的可用空间。请缩短本次输入或选择容量更大的模型。",
  ) {
    super(message);
    this.name = "ContextBudgetError";
  }
}

export function contextBudget(
  resolved: ResolvedContext,
  config = contextConfig(),
) {
  const { contextWindow, maxInputTokens, maxOutputTokens } = resolved.profile;
  const capacity = contextWindow ?? maxInputTokens;
  const outputReserve = Math.min(
    maxOutputTokens ?? 8192,
    8192,
    Math.floor((capacity ?? 120000) / 8),
  );
  const inputWindow = Math.min(
    maxInputTokens ?? Number.POSITIVE_INFINITY,
    contextWindow ? contextWindow - outputReserve : Number.POSITIVE_INFINITY,
  );
  const headroom = Math.min(
    config.fallbackBuffer,
    Math.floor((capacity ?? 120000) * 0.1),
  );
  const limit = capacity
    ? Math.floor(Math.min(capacity * 0.8, inputWindow - headroom))
    : Math.min(
        config.unknownCapacityLimit,
        config.autoCompactLimit - config.fallbackBuffer,
      );
  // An explicitly configured global ceiling remains an optional operator policy.
  const effective = process.env.LOOMIC_AUTO_COMPACT_LIMIT
    ? Math.min(limit, config.autoCompactLimit - config.fallbackBuffer)
    : limit;
  if (effective <= 0)
    throw new ContextBudgetError(
      "当前模型的容量配置不足以容纳输出预留，请检查模型上下文设置。",
    );
  return { limit: effective, capacity, outputReserve };
}

export function isContextOverflow(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const record = current as {
      code?: string;
      name?: string;
      message?: string;
      cause?: unknown;
      error?: unknown;
    };
    if (record.name === "ContextBudgetError") return false;
    if (
      record.code === "context_length_exceeded" ||
      record.name === "ContextOverflowError" ||
      /maximum context length|context (?:window|length).*(?:exceed|too (?:long|large))|input token count.*exceeds|prompt is too long/i.test(
        record.message ?? "",
      )
    )
      return true;
    current = record.cause ?? record.error;
  }
  return false;
}
