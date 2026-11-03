import type { BaseMessage } from "@langchain/core/messages";
import { convertImageReferences } from "./image-reference.js";
import { estimateMessageTokens } from "./token-estimator.js";

export const COMPACTION_CONFIG = {
  autoCompactLimit: 180_000,
  fallbackBuffer: 20_000,
  retainedMessageBudget: 64_000,
  maxRetainedAgentTokens: 10_000,
  unknownCapacityLimit: 120_000,
  summaryTimeoutMs: 60_000,
} as const;

export function contextConfig(env: NodeJS.ProcessEnv = process.env) {
  const positive = (name: string, fallback: number) => {
    const value = Number(env[name]);
    if (env[name] === undefined || env[name] === "") return fallback;
    if (!Number.isSafeInteger(value) || value <= 0)
      throw new Error(`${name} must be a positive integer`);
    return value;
  };
  const config = {
    unknownCapacityLimit: positive(
      "LOOMIC_UNKNOWN_CONTEXT_LIMIT",
      COMPACTION_CONFIG.unknownCapacityLimit,
    ),
    summaryTimeoutMs: positive(
      "LOOMIC_SUMMARY_TIMEOUT_MS",
      COMPACTION_CONFIG.summaryTimeoutMs,
    ),
    autoCompactLimit: positive(
      "LOOMIC_AUTO_COMPACT_LIMIT",
      COMPACTION_CONFIG.autoCompactLimit,
    ),
    fallbackBuffer: positive(
      "LOOMIC_FALLBACK_BUFFER",
      COMPACTION_CONFIG.fallbackBuffer,
    ),
    retainedMessageBudget: positive(
      "LOOMIC_RETAINED_MESSAGE_BUDGET",
      COMPACTION_CONFIG.retainedMessageBudget,
    ),
    maxRetainedAgentTokens: positive(
      "LOOMIC_MAX_RETAINED_AGENT_TOKENS",
      COMPACTION_CONFIG.maxRetainedAgentTokens,
    ),
  };
  if (config.fallbackBuffer >= config.autoCompactLimit)
    throw new Error("Compaction buffer must be smaller than its limit");
  return config;
}

/** Graph messages are the full history; this is a separate request-only projection. */
export class ContextManager {
  readonly persistentHistory: BaseMessage[];
  readonly modelHistory: BaseMessage[];

  constructor(
    messages: BaseMessage[],
    private readonly prefixTokens = 0,
  ) {
    this.persistentHistory = [...messages];
    this.modelHistory = convertImageReferences(messages);
  }

  get tokenUsage() {
    const total = this.modelHistory.reduce(
      (sum, message) => sum + estimateMessageTokens(message),
      0,
    );
    return { total: total + this.prefixTokens, afterPrefix: total };
  }

  checkCompactionNeeded(limit: number) {
    return this.tokenUsage.total >= limit;
  }
}
