import { z } from "zod";
import { midjourneySpeedModeSchema } from "./types.js";
const reference = z
  .object({
    kind: z.enum(["url", "asset"]),
    value: z.string().min(1).max(2048),
  })
  .strict();
export const mjParamsSchema = z
  .object({
    connectionId: z.string().min(1).optional(),
    version: z
      .enum([
        "v8.2",
        "v8.1",
        "v8",
        "v7",
        "v6.1",
        "v6.0",
        "v5.2",
        "niji7",
        "niji6",
        "niji5",
        "custom",
      ])
      .default("v7"),
    customVersion: z
      .string()
      .regex(/^(?:(?:v|niji)\s+)?\d+(?:\.\d+)?$/i)
      .optional(),
    aspectRatio: z
      .string()
      .regex(/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/)
      .refine((v) => {
        const [w, h] = v.split(":").map(Number);
        return Boolean(w && h && w / h >= 0.1 && w / h <= 10);
      }, "比例应在 1:10 至 10:1 之间。")
      .default("1:1"),
    speedMode: midjourneySpeedModeSchema.default("default"),
    stylize: z.number().int().min(0).max(1000).optional(),
    chaos: z.number().int().min(0).max(100).optional(),
    weird: z.number().int().min(0).max(3000).optional(),
    personalize: z.boolean().optional(),
    personalizeCode: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,64}(?:\s+[a-zA-Z0-9_-]{1,64}){0,4}$/)
      .optional(),
    raw: z.boolean().default(true),
    quality: z.enum(["0.25", "0.5", "1", "2", "4"]).optional(),
    tile: z.boolean().optional(),
    seed: z.number().int().min(0).max(4294967295).optional(),
    stop: z.number().int().min(10).max(100).optional(),
    no: z.string().max(500).optional(),
    exp: z.number().int().min(0).max(100).optional(),
    customArgs: z.string().max(300).optional(),
    imageRefs: z.array(z.string().min(1).max(200)).max(5).default([]),
    iw: z.number().min(0).max(3).optional(),
    srefItems: z
      .array(
        z
          .object({
            kind: z.enum(["code", "random", "url", "asset"]),
            value: z.string().min(1).max(2048),
            weight: z.number().min(0).max(1000).optional(),
          })
          .strict(),
      )
      .max(4)
      .default([]),
    sw: z.number().int().min(0).max(1000).optional(),
    sv: z
      .union([
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(6),
      ])
      .optional(),
    consistencyRefs: z.array(reference).max(3).default([]),
    consistencyWeight: z.number().min(0).max(1000).optional(),
  })
  .strict();
export type MjParams = z.infer<typeof mjParamsSchema>;
export const mjButtonSchema = z.object({
  customId: z.string().min(1).max(512),
  emoji: z
    .string()
    .nullish()
    .transform((value) => value ?? ""),
  label: z
    .string()
    .nullish()
    .transform((value) => value ?? ""),
  style: z
    .number()
    .nullish()
    .transform((value) => value ?? undefined),
  type: z
    .number()
    .nullish()
    .transform((value) => value ?? undefined),
});
export type MjButton = z.infer<typeof mjButtonSchema>;
export const mjOperationSchema = z.enum([
  "imagine",
  "action",
  "blend",
  "describe",
  "shorten",
  "zoom",
  "pan",
  "vary_region",
  "video",
  "edits",
]);
export const mjResultSchema = z.object({
  taskId: z.string().min(1),
  connectionId: z.string().min(1),
  speedMode: midjourneySpeedModeSchema,
  action: z.string(),
  resultKind: z.enum(["grid", "single"]),
  finalPrompt: z.string(),
  promptEn: z.string().optional(),
  buttons: z.array(mjButtonSchema),
  seed: z.number().int().min(0).max(4294967295).optional(),
  parentTaskId: z.string().optional(),
  sourceButtonLabel: z.string().optional(),
  phase2Meta: z.record(z.string(), z.unknown()).optional(),
});
export type MjResult = z.infer<typeof mjResultSchema>;
