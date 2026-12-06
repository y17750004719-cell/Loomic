import { contextConfig } from "../config/context-config.js";
import type { ResolvedContext } from "../config/model-profiles.js";

export class ContextBudgetError extends Error {
  constructor(
    message = "上下文整理后仍超出当前模型的可用空间。请缩短本次输入或选择容量更大的模型。",
  ) {
    super(message);
    this.name = "ContextBudgetError";
  }
}

export interface ContextBudget {
  limit: number;
  capacity: number;
  outputReserve: number;
  userLimit: number;
  modelCapacity: number | undefined;
  threshold: number;
  limitedByUser: boolean;
}

export function geminiOutputBudget(
  outputReserve: number,
  maxOutputTokens: number,
  thinkingBudget: number,
  minimumThinkingBudget: number,
) {
  const total = Math.min(maxOutputTokens, outputReserve + thinkingBudget);
  const available = total - outputReserve;
  // A fixed budget below the model's minimum is invalid. Use dynamic thinking if no minimum fits.
  const reasoning =
    total > minimumThinkingBudget
      ? Math.min(thinkingBudget, Math.max(minimumThinkingBudget, available))
      : -1;
  return { maxOutputTokens: total, thinkingBudget: reasoning };
}

export function contextBudget(
  resolved: ResolvedContext,
  config = contextConfig(),
): ContextBudget {
  const { contextWindow, maxInputTokens, maxOutputTokens } = resolved.profile;
  const userLimit = config.userContextLimit;
  const modelCapacity = contextWindow ?? maxInputTokens;
  const capacity = Math.min(userLimit, modelCapacity ?? userLimit);
  const outputReserve = Math.min(
    maxOutputTokens ?? 8192,
    8192,
    Math.floor(capacity / 8),
  );
  const inputWindow = Math.min(
    maxInputTokens ?? Number.POSITIVE_INFINITY,
    contextWindow ? contextWindow - outputReserve : Number.POSITIVE_INFINITY,
  );
  const headroom = Math.min(config.fallbackBuffer, Math.floor(capacity * 0.1));
  const limit = Math.floor(
    Math.min(
      capacity * config.compactThreshold,
      inputWindow - headroom,
      modelCapacity === undefined
        ? (config.unknownCapacityLimit ?? Number.POSITIVE_INFINITY)
        : Number.POSITIVE_INFINITY,
    ),
  );
  if (limit <= 0 || outputReserve <= 0)
    throw new ContextBudgetError(
      "当前模型的容量配置不足以容纳输出预留，请检查模型上下文设置。",
    );
  return {
    limit,
    capacity,
    outputReserve,
    userLimit,
    modelCapacity,
    threshold: config.compactThreshold,
    limitedByUser: modelCapacity === undefined || userLimit < modelCapacity,
  };
}
