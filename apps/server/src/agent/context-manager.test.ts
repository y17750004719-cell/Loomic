import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { retainedCutoff } from "./compaction.js";
import { ContextManager, contextConfig } from "./context-manager.js";
import { convertImageReferences } from "./image-reference.js";
import { estimateMessageTokens, estimateTokens } from "./token-estimator.js";

const image = () =>
  new HumanMessage({
    id: "image-message",
    content: [
      {
        type: "text",
        text: '<input_images><image index="1" asset_id="asset-a" /></input_images>',
      },
      {
        type: "image_url",
        image_url: `data:image/png;base64,${"a".repeat(100_000)}`,
      },
    ],
  });

describe("context projections and estimates", () => {
  it("counts image inputs independently of their encoded byte size", () => {
    expect(estimateMessageTokens(image())).toBeLessThan(2000);
    expect(estimateTokens("中文你好")).toBeGreaterThan(estimateTokens("abcd"));
  });

  it("retains a full history and projects recoverable image references without losing message identity", () => {
    const original = image();
    const context = new ContextManager([original], 100);
    expect(context.persistentHistory[0]).toBe(original);
    expect(context.modelHistory[0]).toBeInstanceOf(HumanMessage);
    expect(context.modelHistory[0]?.id).toBe("image-message");
    expect(JSON.stringify(context.modelHistory)).not.toContain("base64");
    expect(JSON.stringify(original)).toContain("base64");
    expect(JSON.stringify(context.modelHistory)).toContain("[Image: asset-a]");
    expect(context.tokenUsage.total - context.tokenUsage.afterPrefix).toBe(100);
    expect(context.checkCompactionNeeded(context.tokenUsage.total)).toBe(true);
    expect(context.checkCompactionNeeded(context.tokenUsage.total + 1)).toBe(
      false,
    );
  });

  it("keeps unknown legacy images recoverable and handles configured recent-image retention", () => {
    const unknown = new HumanMessage({
      content: [{ type: "image_url", image_url: "data:image/png;base64,aA==" }],
    });
    expect(convertImageReferences([unknown])[0]).toBe(unknown);
    const recent = image();
    expect(convertImageReferences([image(), recent], 1)[1]).toBe(recent);
  });

  it("does not cut a parallel tool-call group in half or drop the newest user request", () => {
    const call = new AIMessage({
      content: "",
      tool_calls: [
        { id: "one", name: "tool", args: {} },
        { id: "two", name: "tool", args: {} },
      ],
    });
    const messages = [
      new HumanMessage("old"),
      call,
      new ToolMessage({ content: "x".repeat(400), tool_call_id: "one" }),
      new ToolMessage({ content: "result", tool_call_id: "two" }),
    ];
    expect(retainedCutoff(messages, 20)).toBe(0);
    expect(retainedCutoff([new HumanMessage("x".repeat(1000))], 20)).toBe(0);
  });

  it("rejects invalid compaction environment values", () => {
    expect(contextConfig({})).toMatchObject({
      userContextLimit: 256000,
      compactThreshold: 0.8,
      autoCompactLimit: undefined,
      unknownCapacityLimit: undefined,
      retainedMessageBudget: 64000,
    });
    expect(() => contextConfig({ LOOMIC_AUTO_COMPACT_LIMIT: "-1" })).toThrow();
    expect(() => contextConfig({ LOOMIC_FALLBACK_BUFFER: "256000" })).toThrow();
    expect(() =>
      contextConfig({ LOOMIC_AUTO_COMPACT_LIMIT: "20000" }),
    ).toThrow();
  });

  it.each(["0", "-0.1", "1.1", "NaN", "Infinity", "nonsense"])(
    "rejects invalid threshold %s",
    (value) => {
      expect(() => contextConfig({ LOOMIC_COMPACT_THRESHOLD: value })).toThrow(
        /LOOMIC_COMPACT_THRESHOLD/,
      );
    },
  );

  it.each(["0", "-1", "1.5", "Infinity", "9007199254740992"])(
    "rejects invalid user window %s",
    (value) => {
      expect(() => contextConfig({ LOOMIC_USER_CONTEXT_LIMIT: value })).toThrow(
        /LOOMIC_USER_CONTEXT_LIMIT/,
      );
    },
  );

  it("accepts explicit local windows and fractional thresholds without activating blank legacy caps", () => {
    expect(
      contextConfig({
        LOOMIC_USER_CONTEXT_LIMIT: "128000",
        LOOMIC_COMPACT_THRESHOLD: "0.625",
        LOOMIC_AUTO_COMPACT_LIMIT: " ",
        LOOMIC_UNKNOWN_CONTEXT_LIMIT: "",
      }),
    ).toMatchObject({
      userContextLimit: 128000,
      compactThreshold: 0.625,
      autoCompactLimit: undefined,
      unknownCapacityLimit: undefined,
    });
    expect(
      contextConfig({ LOOMIC_COMPACT_THRESHOLD: "1" }).compactThreshold,
    ).toBe(1);
  });
});
