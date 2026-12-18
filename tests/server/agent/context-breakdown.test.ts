import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { expect, it } from "vitest";
import { measureContextBreakdown } from "../../../apps/server/src/agent/context-breakdown.js";
import { estimateRequestMessage } from "../../../apps/server/src/agent/token-estimator.js";

it("partitions the final request without counting summaries or inline images twice", async () => {
  const summary = new HumanMessage({
    content: "Earlier conversation",
    additional_kwargs: { lc_source: "summarization" },
  });
  const message = new HumanMessage("Image reference: asset:123");
  const image = new HumanMessage({
    content: [{ type: "image_url", image_url: "data:image/png;base64,eA==" }],
    additional_kwargs: { loomic_request_only: true },
  });
  const input = {
    systemMessage: new SystemMessage("System"),
    tools: [],
    messages: [summary, message],
    temporary: [image],
    profile: {},
  };
  const result = await measureContextBreakdown(input);
  expect(result.messages).toBe(await estimateRequestMessage(message, {}));
  expect(result.summary).toBe(await estimateRequestMessage(summary, {}));
  expect(result.temporary).toBe(await estimateRequestMessage(image, {}));
  expect(result.total).toBe(
    result.system +
      result.tools +
      result.messages +
      result.temporary +
      result.summary,
  );
  const idle = await measureContextBreakdown({ ...input, temporary: [] });
  expect(idle.temporary).toBe(0);
  expect(idle.total).toBe(result.total - result.temporary);
});
