import { describe, expect, it } from "vitest";
import {
  formatImageOutputSummary,
  normalizeImageOutputOptions,
} from "../../packages/shared/src/image-capability-normalize.js";
import type { ImageModelCapabilities } from "../../packages/shared/src/image-generation.js";

const caps = {
  outputFormats: ["png", "jpg", "webp", "gif", "svg"],
  inputModes: ["text-to-image", "image-to-image"],
  resolutions: ["1k"],
  qualities: ["low", "high"],
  defaultQuality: "low",
  maxOutputs: 1,
  backgrounds: ["auto", "transparent"],
  supportsOutputCompression: true,
  complexityLevels: ["high"],
  inputFidelities: ["high"],
  supportsExactSize: true,
  exactSizes: ["1024x1024"],
  gif: {
    modes: ["text-to-image"],
    frameCountRange: [3, 12],
    minFrameDurationMs: 30,
    frameDurationStepMs: 15,
    excludeComplexity: true,
  },
  svg: {
    modes: ["text-to-image"],
    model: "renderer",
    modelRequired: true,
    reasoningEfforts: ["low"],
  },
} satisfies ImageModelCapabilities;

describe("image capability normalization", () => {
  it("independently resolves quality when the model has no format option", () => {
    expect(
      normalizeImageOutputOptions(
        { ...caps, outputFormats: [] },
        { quality: "max" },
        "text-to-image",
      ),
    ).toEqual({ quality: "low" });
  });

  it("applies the declared GIF bounds and mode constraints", () => {
    const gif = {
      outputFormat: "gif",
      frameCount: 30,
      frameDurationMs: 100,
      background: "transparent",
      outputCompression: 40,
      complexity: "high",
      size: "2048x2048",
      inputFidelity: "high",
    } as const;
    expect(normalizeImageOutputOptions(caps, gif, "text-to-image")).toEqual({
      outputFormat: "gif",
      frameCount: 12,
      frameDurationMs: 105,
    });
    expect(normalizeImageOutputOptions(caps, gif, "image-to-image")).toEqual({
      outputFormat: "png",
      background: "transparent",
      complexity: "high",
      inputFidelity: "high",
    });
    expect(formatImageOutputSummary(caps, { outputFormat: "gif" })).toBe(
      "GIF · 3 帧 · 30ms",
    );
  });

  it("fills the fixed SVG model and keeps only permitted reasoning", () => {
    expect(
      normalizeImageOutputOptions(
        caps,
        {
          outputFormat: "svg",
          background: "transparent",
          svg: { model: "stale", reasoning: { effort: "high" } },
        },
        "text-to-image",
      ),
    ).toEqual({ outputFormat: "svg", svg: { model: "renderer" } });
    expect(formatImageOutputSummary(caps, { outputFormat: "svg" })).toBe(
      "SVG · renderer",
    );
  });

  it("allows compression on JPEG and preserves transparent WebP", () => {
    const options = {
      background: "transparent",
      outputCompression: 82.2,
    } as const;
    expect(
      normalizeImageOutputOptions(
        caps,
        { ...options, outputFormat: "jpg" },
        "text-to-image",
      ),
    ).toEqual({ outputFormat: "jpg", outputCompression: 82 });
    expect(
      normalizeImageOutputOptions(
        caps,
        { ...options, outputFormat: "webp" },
        "text-to-image",
      ),
    ).toEqual({
      outputFormat: "webp",
      outputCompression: 82,
      background: "transparent",
    });
  });
  it("clears explicit dimensions for automatic-only GIF output", () => {
    expect(
      normalizeImageOutputOptions(
        { ...caps, gif: { ...caps.gif, requiresAutoSize: true } },
        { outputFormat: "gif", size: "1024x1024" },
        "text-to-image",
      ),
    ).toEqual({ outputFormat: "gif" });
  });
});
