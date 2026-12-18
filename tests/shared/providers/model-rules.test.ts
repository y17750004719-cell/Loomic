import { describe, expect, it } from "vitest";
import {
  classifyConnectionModel,
  modelRulesSchema,
} from "../../../packages/shared/src/providers/model-rules.js";
import { getGeminiThinkingConfig } from "../../../packages/shared/src/providers/thinking.js";

describe("official model rules", () => {
  it("omits unsupported thinking options and leaves newer model budgets to their native defaults", () => {
    expect(getGeminiThinkingConfig("gemini-2.0-flash")).toBeUndefined();
    expect(getGeminiThinkingConfig("gemini-2.5-flash", false)).toBeUndefined();
    expect(getGeminiThinkingConfig("gemini-2.5-pro")).toEqual({
      includeThoughts: true,
      thinkingBudget: -1,
    });
    expect(getGeminiThinkingConfig("gemini-3.1-pro-preview")).toEqual({
      includeThoughts: true,
    });
  });
  it("accepts an optional explicit vision capability on the connection model", () => {
    expect(
      modelRulesSchema.parse({
        alias: { category: "chat", supportsVision: false },
        legacy: {},
      }),
    ).toEqual({
      alias: { category: "chat", supportsVision: false },
      legacy: {},
    });
  });
  it("lets a relay alias select official rules without replacing the request model", () => {
    const rules = modelRulesSchema.parse({
      "vendor-premium": { baseModel: "gpt-image-2.6-flare", category: "image" },
    });
    expect(classifyConnectionModel("vendor-premium", rules)).toBe("image");
    expect(
      classifyConnectionModel("video-named-chat", {
        "video-named-chat": { category: "chat" },
      }),
    ).toBe("chat");
    expect(
      modelRulesSchema.safeParse({ alias: { baseModel: "", secret: "value" } })
        .success,
    ).toBe(false);
  });
});
