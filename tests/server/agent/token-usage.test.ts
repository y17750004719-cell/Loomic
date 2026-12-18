import { AIMessage, HumanMessage } from "@langchain/core/messages";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import {
  estimateImageTokens,
  estimateMessageTokens,
  estimateRequestMessage,
  estimateTokens,
} from "../../../apps/server/src/agent/token-estimator.js";
import {
  addUsage,
  extractUsage,
} from "../../../apps/server/src/agent/token-usage.js";
import { recordEstimateDeviation } from "../../../apps/server/src/agent/usage-calibration.js";

describe("provider usage normalization", () => {
  it("uses LangChain totals without double counting cache or reasoning", () => {
    const usage = extractUsage({
      usage_metadata: {
        input_tokens: 100,
        output_tokens: 30,
        total_tokens: 130,
        input_token_details: { cache_read: 80 },
        output_token_details: { reasoning: 20 },
      },
    });
    expect(usage).toEqual({
      inputTokens: 100,
      outputTokens: 30,
      totalTokens: 130,
      cachedInputTokens: 80,
      reasoningOutputTokens: 20,
    });
    if (!usage) throw new Error("Missing test usage");
    expect(addUsage(usage, usage)).toMatchObject({
      inputTokens: 200,
      outputTokens: 60,
      totalTokens: 260,
    });
  });
  it("reads Responses, compatible chat and native Gemini samples", () => {
    expect(
      extractUsage({
        response_metadata: {
          usage: {
            input_tokens: 100,
            output_tokens: 20,
            input_tokens_details: { cached_tokens: 50 },
          },
        },
      }),
    ).toMatchObject({
      inputTokens: 100,
      outputTokens: 20,
      totalTokens: 120,
      cachedInputTokens: 50,
    });
    expect(
      extractUsage({
        usage: {
          prompt_tokens: 100,
          completion_tokens: 30,
          prompt_cache_hit_tokens: 60,
          completion_tokens_details: { reasoning_tokens: 20 },
        },
      }),
    ).toMatchObject({
      inputTokens: 100,
      outputTokens: 30,
      totalTokens: 130,
      cachedInputTokens: 60,
    });
    expect(
      extractUsage({
        usageMetadata: {
          promptTokenCount: 100,
          candidatesTokenCount: 10,
          thoughtsTokenCount: 20,
          cachedContentTokenCount: 60,
          totalTokenCount: 130,
        },
      }),
    ).toMatchObject({
      inputTokens: 100,
      outputTokens: 30,
      totalTokens: 130,
      reasoningOutputTokens: 20,
    });
  });
  it("does not turn absent, nonfinite or negative counts into fake zero measurements", () => {
    expect(extractUsage({})).toBeUndefined();
    expect(
      extractUsage({ usage_metadata: { input_tokens: -1, output_tokens: 5 } }),
    ).toBeUndefined();
    expect(
      extractUsage({
        usage: { prompt_tokens: Number.NaN, completion_tokens: 5 },
      }),
    ).toBeUndefined();
    expect(
      extractUsage({ usage_metadata: { input_tokens: 0, output_tokens: 0 } }),
    ).toMatchObject({ totalTokens: 0 });
  });
  it("records error without dynamically changing the estimator", () => {
    expect(recordEstimateDeviation("route", 50000, 55000)).toBe(10);
  });
});

it("counts streamed text once regardless of how many indexed chunks carry it", () => {
  const text = "合成测试文本，检查计量。".repeat(10);
  const chunked = new AIMessage({
    content: [...text].map((text, index) => ({ type: "text", text, index })),
  });
  expect(estimateMessageTokens(chunked)).toBe(
    estimateMessageTokens(new AIMessage(text)),
  );
  const image = new HumanMessage({
    content: [{ type: "image_url", image_url: "data:image/png;base64,AA==" }],
  });
  expect(estimateMessageTokens(image)).toBe(4 + 1844);
});

it("meters the native Responses replay without also counting its stream fragments or tool calls", () => {
  const message = new AIMessage({
    content: [
      { type: "reasoning", reasoning: "stream fragments ".repeat(100) },
    ],
    tool_calls: [{ id: "call", name: "probe", args: { value: "OK" } }],
    response_metadata: {
      output: [
        {
          type: "reasoning",
          summary: [{ type: "summary_text", text: "summary" }],
        },
        {
          type: "message",
          content: [{ type: "output_text", text: "OK", annotations: [] }],
        },
        { type: "function_call", name: "probe", arguments: '{"value":"OK"}' },
      ],
    },
  });
  expect(estimateMessageTokens(message)).toBe(
    4 +
      estimateTokens("summary") +
      estimateTokens("OK") +
      estimateTokens({ name: "probe", arguments: '{"value":"OK"}' }),
  );
});

it.each(
  [undefined, [], [null], [{ text: "missing type" }], [{ type: 1 }]].map(
    (output) => ({ output }),
  ),
)("falls back to content for unusable native output $output", ({ output }) => {
  const content = "Use the message content";
  expect(
    estimateMessageTokens(
      new AIMessage({ content, response_metadata: { output } }),
    ),
  ).toBe(estimateMessageTokens(new AIMessage(content)));
});

it("uses standard v1 content and conservatively counts unknown native items", () => {
  const output = [{ type: "custom_output", payload: "preserve this" }];
  expect(
    estimateMessageTokens(
      new AIMessage({ content: "ignored", response_metadata: { output } }),
    ),
  ).toBe(4 + estimateTokens(output[0]));
  expect(
    estimateMessageTokens(
      new AIMessage({
        content: [{ type: "text", text: "standard content" }],
        response_metadata: { output, output_version: "v1" },
      }),
    ),
  ).toBe(estimateMessageTokens(new AIMessage("standard content")));
});

it("does not subtract content images absent from the native replay", async () => {
  const pixels = await sharp({
    create: { width: 320, height: 240, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const message = new AIMessage({
    content: [
      {
        type: "image_url",
        image_url: `data:image/png;base64,${pixels.toString("base64")}`,
      },
    ],
    response_metadata: {
      output: [
        { type: "message", content: [{ type: "output_text", text: "OK" }] },
      ],
    },
  });
  expect(
    await estimateRequestMessage(message, {
      imageTokenCalculation: "gemini-tiles",
    }),
  ).toBe(4 + estimateTokens("OK"));
});

it("uses route-specific dimension heuristics and a marked generic fallback", () => {
  expect(estimateImageTokens(512, 512, "openai-tiles", "low")).toBe(85);
  expect(estimateImageTokens(512, 512, "openai-tiles")).toBe(255);
  expect(estimateImageTokens(2048, 2048, "openai-tiles")).toBe(765);
  expect(estimateImageTokens(128, 8192, "openai-tiles")).toBe(765);
  expect(estimateImageTokens(384, 384, "gemini-tiles")).toBe(258);
  expect(estimateImageTokens(2048, 2048, "gemini-tiles")).toBe(2322);
  expect(estimateImageTokens(2048, 2048, "fixed")).toBe(1844);
});

it("meters the actual inline preview dimensions and preserves the fallback for missing pixels", async () => {
  const pixels = await sharp({
    create: { width: 320, height: 240, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const message = new HumanMessage({
    content: [
      {
        type: "image_url",
        image_url: {
          url: `data:image/png;base64,${pixels.toString("base64")}`,
        },
      },
    ],
  });
  const generic = estimateMessageTokens(message);
  expect(
    await estimateRequestMessage(message, {
      imageTokenCalculation: "gemini-tiles",
    }),
  ).toBe(generic - 1844 + 258);
  expect(await estimateRequestMessage(message, {})).toBe(generic);
  const missing = new HumanMessage({
    content: [
      { type: "image_url", image_url: "https://example.test/missing.png" },
    ],
  });
  expect(
    await estimateRequestMessage(missing, {
      imageTokenCalculation: "gemini-tiles",
    }),
  ).toBe(estimateMessageTokens(missing));
});

it("shares image dimensions across recreated blocks and profiles and refreshes changed image data", async () => {
  const smallImage = await sharp({
    create: { width: 317, height: 239, channels: 3, background: "#a13b7c" },
  })
    .png()
    .toBuffer();
  const largeImage = await sharp({
    create: { width: 1024, height: 1024, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  const block = {
    type: "image_url" as const,
    image_url: `data:image/png;base64,${smallImage.toString("base64")}`,
  };
  const message = new HumanMessage({ content: [block] });
  const metadata = vi.spyOn(sharp.prototype, "metadata");

  try {
    const generic = estimateMessageTokens(message);
    const recreated = () => new HumanMessage({ content: [{ ...block }] });
    const [gemini, openai] = await Promise.all([
      estimateRequestMessage(message, {
        imageTokenCalculation: "gemini-tiles",
      }),
      estimateRequestMessage(recreated(), {
        imageTokenCalculation: "openai-tiles",
      }),
    ]);
    expect(gemini).toBe(generic - 1844 + 258);
    expect(openai).toBe(generic - 1844 + 255);
    expect(
      await Promise.all(
        Array.from({ length: 3 }, () =>
          estimateRequestMessage(recreated(), {
            imageTokenCalculation: "gemini-tiles",
          }),
        ),
      ),
    ).toEqual(Array(3).fill(generic - 1844 + 258));
    expect(metadata).toHaveBeenCalledTimes(1);

    block.image_url = `data:image/png;base64,${largeImage.toString("base64")}`;
    expect(
      await estimateRequestMessage(message, {
        imageTokenCalculation: "gemini-tiles",
      }),
    ).toBe(generic - 1844 + 1032);
    expect(metadata).toHaveBeenCalledTimes(2);
  } finally {
    metadata.mockRestore();
  }
});

it("evicts old image dimensions without retaining an unlimited content cache", async () => {
  const png = await sharp({
    create: { width: 1, height: 1, channels: 3, background: "#284765" },
  })
    .png()
    .toBuffer();
  const measure = (index: number) =>
    estimateRequestMessage(
      new HumanMessage({
        content: [
          {
            type: "image_url",
            image_url: `data:image/png;sample=${index};base64,${png.toString("base64")}`,
          },
        ],
      }),
      { imageTokenCalculation: "gemini-tiles" },
    );
  const metadata = vi.spyOn(sharp.prototype, "metadata");
  try {
    for (let index = 0; index < 130; index++) await measure(index);
    expect(metadata).toHaveBeenCalledTimes(130);
    await measure(129);
    expect(metadata).toHaveBeenCalledTimes(130);
    await measure(0);
    expect(metadata).toHaveBeenCalledTimes(131);
  } finally {
    metadata.mockRestore();
  }
});
