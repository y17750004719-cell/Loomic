import { z } from "zod";
import { classifyModel } from "../model-category.js";
import { thinkingControlModeSchema, thinkingEffortSchema } from "./thinking.js";

export const modelRuleSchema = z
  .object({
    category: z.enum(["chat", "image", "video"]).optional(),
    baseModel: z.string().trim().min(1).max(200).optional(),
    supportsThinking: z.boolean().optional(),
    thinkingMode: thinkingControlModeSchema.optional(),
    thinkingEfforts: z.array(thinkingEffortSchema).optional(),
    supportsVision: z.boolean().optional(),
  })
  .strict();
export const modelRulesSchema = z.record(modelRuleSchema);
export type ModelRules = z.infer<typeof modelRulesSchema>;

export function classifyConnectionModel(model: string, rules?: ModelRules) {
  return (
    rules?.[model]?.category ??
    classifyModel(rules?.[model]?.baseModel ?? model)
  );
}
