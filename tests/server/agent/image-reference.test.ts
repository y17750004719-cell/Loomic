import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { retainedCutoff } from "../../../apps/server/src/agent/compaction.js";
import { convertImageReferences } from "../../../apps/server/src/agent/image-reference.js";
import {
  estimateMessageTokens,
  estimateTokens,
} from "../../../apps/server/src/agent/token-estimator.js";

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
    const modelHistory = convertImageReferences([original]);
    expect(modelHistory[0]).toBeInstanceOf(HumanMessage);
    expect(modelHistory[0]?.id).toBe("image-message");
    expect(JSON.stringify(modelHistory)).not.toContain("base64");
    expect(JSON.stringify(original)).toContain("base64");
    expect(JSON.stringify(modelHistory)).toContain("[Image: asset-a]");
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
});
