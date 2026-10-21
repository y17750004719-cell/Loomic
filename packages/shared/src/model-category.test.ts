import { describe, expect, it } from "vitest";

import { classifyModel } from "./index.js";

describe("model categories", () => {
  it.each([
    ["nano-banana-2.1", "image"],
    ["NANO-BANANA-2.1", "image"],
    ["Nano-Banana-2.1", "image"],
    ["imagen-3.0-fast", "image"],
    ["imagen-3.0-generate-001", "image"],
    ["dall-e-3", "image"],
    ["dall-e-2", "image"],
    ["flux-pro", "image"],
    ["stable-diffusion-xl", "image"],
    ["sd-medium", "image"],
    ["sd3-medium", "image"],
    ["sdxl-turbo", "image"],
    ["playground-v2.5", "image"],
    ["ideogram-v3", "image"],
    ["midjourney-v6", "image"],
    ["firefly-v3", "image"],
    ["gemini-2.5-pro", "chat"],
    ["gemini-2.0-flash-exp", "chat"],
    ["gemini-exp-1206", "chat"],
    ["gpt-4", "chat"],
    ["gpt-4-turbo", "chat"],
    ["gpt-3.5-turbo", "chat"],
    ["claude-opus-5-5", "chat"],
    ["llama-3-70b", "chat"],
    ["unknown-model-123", "chat"],
    ["veo-2", "video"],
    ["sora-turbo", "video"],
    ["runway-gen-3", "video"],
    ["pika-1.5", "video"],
    ["image-to-video-turbo", "video"],
    ["nano-banana-video", "video"],
  ])("classifies %s as %s", (model, category) => {
    expect(classifyModel(model)).toBe(category);
  });
});
