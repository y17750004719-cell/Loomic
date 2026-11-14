import { describe, expect, it } from "vitest";
import {
  openAIImagesEditsRequestSchema,
  openAIImagesGenerationsRequestSchema,
} from "./openai-images-schema.js";

describe("OpenAI Images API baseline schemas", () => {
  it("accepts generation fields from the official request shape", () => {
    expect(
      openAIImagesGenerationsRequestSchema.parse({
        model: "gpt-image-2.6-flare",
        prompt: "A red fox",
        n: 2,
        size: "1024x1024",
        quality: "high",
        background: "transparent",
        output_format: "png",
        stream: true,
        partial_images: 2,
        safety_identifier: "user-hash",
        user: "legacy-user-id",
      }),
    ).toMatchObject({ stream: true, partial_images: 2, n: 2 });
  });

  it("accepts edits references and edit-only official fields", () => {
    const request = openAIImagesEditsRequestSchema.parse({
      prompt: "Replace the sky",
      images: [
        { file_id: "file_123" },
        { image_url: "https://cdn.test/ref.png" },
      ],
      mask: { image_url: "https://cdn.test/mask.png" },
      input_fidelity: "high",
      output_format: "svg",
      n: 1,
      svg: { reasoning: { effort: "xhigh" } },
    });
    expect(request.images).toHaveLength(2);
    expect(request).toMatchObject({
      input_fidelity: "high",
      output_format: "svg",
    });
  });

  it("keeps legacy generation fields available to legacy models", () => {
    expect(
      openAIImagesGenerationsRequestSchema.parse({
        model: "dall-e-3",
        prompt: "A red fox",
        quality: "hd",
        response_format: "url",
        style: "vivid",
      }),
    ).toMatchObject({
      quality: "hd",
      response_format: "url",
      style: "vivid",
    });
  });

  it.each([
    { model: "gpt-image-2", prompt: "" },
    { model: "gpt-image-2", prompt: "A cat", n: 11 },
    {
      model: "gpt-image-2",
      prompt: "A cat",
      output_format: "png",
      output_compression: 80,
    },
    {
      model: "gpt-image-2",
      prompt: "A cat",
      output_format: "svg",
      n: 2,
    },
    {
      model: "gpt-image-2",
      prompt: "A cat",
      output_format: "gif",
      stream: true,
    },
    {
      model: "gpt-image-2",
      prompt: "A cat",
      partial_images: 1,
    },
    {
      model: "gpt-image-2.6-flare",
      prompt: "A cat",
      frame_count: 4,
    },
    {
      model: "gpt-image-2.6-flare",
      prompt: "A cat",
      svg: { reasoning: { effort: "high" } },
    },
    {
      model: "gpt-image-2.6-flare",
      prompt: "A cat",
      style: "vivid",
    },
    {
      model: "gpt-image-2.6-flare",
      prompt: "A cat",
      response_format: "url",
    },
    {
      model: "gpt-image-2.6-flare",
      prompt: "A cat",
      quality: "hd",
    },
  ])("rejects invalid generation fields or combinations: %j", (value) => {
    expect(openAIImagesGenerationsRequestSchema.safeParse(value).success).toBe(
      false,
    );
  });

  it.each([
    { prompt: "Edit", images: [] },
    { prompt: "Edit", images: [{}] },
    { prompt: "Edit", images: [{ file_id: "file_123", image_url: "x" }] },
    {
      prompt: "Edit",
      images: [{ file_id: "file_123" }],
      mask: { file_id: "mask_123" },
      markup: { file_id: "markup_123" },
    },
    {
      prompt: "Edit",
      images: [{ file_id: "file_123" }],
      output_format: "gif",
      mask: { file_id: "mask_123" },
    },
    {
      prompt: "Edit",
      images: [{ file_id: "file_123" }],
      output_format: "gif",
      markup: { file_id: "markup_123" },
    },
    {
      prompt: "Edit",
      images: [{ file_id: "file_123" }],
      output_format: "png",
      frame_duration_ms: 100,
    },
    {
      prompt: "Edit",
      images: [{ file_id: "file_123" }],
      output_format: "png",
      svg: { reasoning: { effort: "high" } },
    },
  ])("rejects invalid edit references or combinations: %j", (value) => {
    expect(openAIImagesEditsRequestSchema.safeParse(value).success).toBe(false);
  });
});
