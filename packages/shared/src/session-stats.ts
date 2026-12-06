import { z } from "zod";
import { tokenUsageSchema } from "./context.js";

const count = z.number().int().nonnegative().safe();
const milliseconds = z.number().finite().nonnegative();
const usageByKindSchema = z.object({
  main: tokenUsageSchema.optional(),
  subagent: tokenUsageSchema.optional(),
  summary: tokenUsageSchema.optional(),
  critic: tokenUsageSchema.optional(),
});

export const toolLatencySchema = z.object({
  avgMs: milliseconds,
  maxMs: milliseconds,
  callCount: count,
  parallel: z.boolean(),
  totalWallTimeMs: milliseconds,
});

export const runPerformanceSchema = z.object({
  requestCount: count,
  usageSampleCount: count,
  requests: z
    .array(
      z.object({
        kind: z.enum(["main", "subagent", "summary", "critic"]),
        latencyMs: milliseconds,
        timeToFirstTokenMs: milliseconds.optional(),
        outputTokens: count.optional(),
        outputStreamMs: milliseconds.optional(),
      }),
    )
    .max(20),
  toolLatencies: z.record(toolLatencySchema),
  toolTotalMs: milliseconds,
  toolWallTimeMs: milliseconds,
  usageByKind: usageByKindSchema.optional(),
});
export type RunPerformance = z.infer<typeof runPerformanceSchema>;

export const sessionUsageSchema = z.object({
  sessionId: z.string().min(1),
  usage: tokenUsageSchema.optional(),
  runCount: count,
  reportedRunCount: count,
  usageComplete: z.boolean(),
  usageByKind: usageByKindSchema.optional(),
  cacheUsageComplete: z.boolean(),
  updatedAt: z.string().datetime({ offset: true }),
});
export type SessionUsage = z.infer<typeof sessionUsageSchema>;

export const performanceMetricsSchema = z.object({
  sessionId: z.string().min(1),
  avgTimeToFirstToken: milliseconds.optional(),
  avgLatency: milliseconds.optional(),
  tokensPerSecond: milliseconds.optional(),
  toolLatencies: z.record(toolLatencySchema),
  cacheHitRate: z.number().min(0).max(1).optional(),
  sampleCount: count,
  toolTotalMs: milliseconds,
  toolWallTimeMs: milliseconds,
  lastUpdated: z.string().datetime({ offset: true }),
});
export type PerformanceMetrics = z.infer<typeof performanceMetricsSchema>;

export const sessionStatsSchema = z.object({
  usage: sessionUsageSchema,
  performance: performanceMetricsSchema,
});
export type SessionStats = z.infer<typeof sessionStatsSchema>;
