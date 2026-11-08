import { describe, expect, it } from "vitest";
import { imageOutputOptionsSchema } from "../image-options.js";

describe("OpenAI image output options and legacy requests", () => {
  it.each([
    { outputFormat: "png", background: "transparent" },
    { background: "transparent" },
    { outputFormat: "webp", background: "transparent", outputCompression: 0 },
    { outputFormat: "jpg", outputCompression: 100 },
    {
      outputFormat: "gif",
      frameCount: 9,
      frameDurationMs: 200,
      complexity: "medium",
    },
  ])("accepts compatible output options %j", (options) => {
    expect(imageOutputOptionsSchema.safeParse(options).success).toBe(true);
  });
  it.each([
    { outputFormat: "jpg", background: "transparent" },
    { outputFormat: "gif", background: "transparent" },
    { outputFormat: "png", outputCompression: 50 },
    { outputCompression: 50 },
    { outputFormat: "webp", outputCompression: 101 },
    { complexity: "auto" },
  ])("rejects incompatible output options %j", (options) => {
    expect(imageOutputOptionsSchema.safeParse(options).success).toBe(false);
  });
});
