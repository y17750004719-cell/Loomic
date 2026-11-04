import { z } from "zod";

const count = z.number().int().nonnegative().safe();
export const modelContextSchema = z
  .object({
    contextWindow: count.positive().optional(),
    maxInputTokens: count.positive().optional(),
    maxOutputTokens: count.positive().optional(),
    imageTokenCalculation: z
      .enum(["fixed", "openai-tiles", "gemini-tiles"])
      .optional(),
  })
  .strict();
export type ModelContext = z.infer<typeof modelContextSchema>;

// Input includes cache reads/writes; output includes reasoning. Subdivisions must not be added again.
export const tokenUsageSchema = z.object({
  inputTokens: count,
  outputTokens: count,
  cachedInputTokens: count.optional(),
  cacheWriteInputTokens: count.optional(),
  reasoningOutputTokens: count.optional(),
  totalTokens: count,
});
export type TokenUsage = z.infer<typeof tokenUsageSchema>;

export const contextBreakdownSchema = z.object({
  system: count,
  tools: count,
  messages: count,
  temporary: count,
  summary: count,
  total: count,
  source: z.literal("estimated"),
});
export type ContextBreakdown = z.infer<typeof contextBreakdownSchema>;

export const contextStatusSchema = z.object({
  route: z.string().min(1),
  tokens: count,
  source: z.enum(["estimate", "provider-based"]),
  capacity: count.positive().optional(),
  capacitySource: z.enum(["configuration", "catalog", "sdk", "unknown"]),
  inputBudget: count.positive(),
  outputReserve: count,
  userLimit: count.positive().optional(),
  modelCapacity: count.positive().optional(),
  thresholdRatio: z.number().positive().max(1).optional(),
  limitedByUser: z.boolean().optional(),
  lastProviderUsage: tokenUsageSchema.optional(),
  cumulativeUsage: tokenUsageSchema.optional(),
  breakdown: contextBreakdownSchema.optional(),
  updatedAt: z.string().datetime({ offset: true }),
});
export type ContextStatus = z.infer<typeof contextStatusSchema>;

export const compactionDetailsSchema = z.object({
  beforeTokens: count,
  afterTokens: count,
  compactedMessageCount: count,
  retainedMessageCount: count,
  historyVersion: count,
});
