import { describe, expect, it } from "vitest";
import {
  imageModelSupportsAspectRatio,
  normalizeImageAspectRatioSelection,
  resolveImageAspectRatioSubmission,
} from "../../packages/shared/src/image-aspect-ratio.js";
import {
  calculateImageSize,
  resolveImageOptions,
} from "../../packages/shared/src/image-generation.js";
import {
  canonicalImageRequestSchema,
  matchImageRatioPreset,
  normalizeCanonicalAspectRatio,
} from "../../packages/shared/src/image-request.js";
import {
  createImageJobRequestSchema,
  imageGenerationPayloadSchema,
  videoGenerationPayloadSchema,
} from "../../packages/shared/src/job-contracts.js";

describe("canonical image request", () => {
  it("accepts canonical settings and matches equivalent presets", () => {
    expect(normalizeCanonicalAspectRatio("wide")).toBe("16:9");
    expect(matchImageRatioPreset("32:18")).toBe("wide");
    const request = {
      aspectRatio: "32:18",
      resolution: "1k",
      size: "1280x720",
      inputFidelity: "high",
    } as const;
    expect(canonicalImageRequestSchema.parse(request)).toEqual(request);
    const options = resolveImageOptions(request);
    expect(
      calculateImageSize(
        options.ratio,
        options.resolution,
        options.customRatio,
      ),
    ).toEqual({ width: 1280, height: 720 });
  });

  it.each([
    { size: "1024*1024" },
    { aspectRatio: "1:0" },
    { aspectRatio: "auto" },
    { aspectRatioMode: "provider", aspectRatio: "2:3" },
    { aspectRatioMode: "provider", size: "1024x1024" },
    { unknown: true },
    { apiVersion: "v2" },
    { ratio: "wide" },
    { customRatio: "16:9" },
    { providerOptions: { openai: { size: "1536x1024" } } },
    { provider_options: { zhenzhen: {} } },
    { gifOptions: { frameCount: 6 } },
  ])("rejects invalid canonical request fields %j", (fields) => {
    expect(canonicalImageRequestSchema.safeParse(fields).success).toBe(false);
  });

  it("rejects unknown top-level and nested legacy keys at HTTP/job schemas", () => {
    for (const schema of [
      createImageJobRequestSchema,
      imageGenerationPayloadSchema,
    ]) {
      expect(() => schema.parse({ prompt: "test", unknown: true })).toThrow();
      expect(() =>
        schema.parse({
          prompt: "test",
          provider_options: { openai: { unknown: true } },
        }),
      ).toThrow();
      expect(() =>
        schema.parse({ prompt: "test", api_version: "v2" }),
      ).toThrow();
    }
  });

  it("accepts internal placement on generation payloads but not HTTP requests", () => {
    const placement = {
      run_id: "run",
      reference_asset_ids: ["asset"],
      visible_bounds: { x: 0, y: 0, width: 800, height: 600 },
    };
    expect(
      imageGenerationPayloadSchema.parse({ prompt: "test", placement })
        .placement,
    ).toEqual(placement);
    expect(
      videoGenerationPayloadSchema.parse({ prompt: "test", placement })
        .placement,
    ).toEqual(placement);
    expect(() =>
      imageGenerationPayloadSchema.parse({
        prompt: "test",
        placement: { ...placement, extra: true },
      }),
    ).toThrow();
    expect(() =>
      createImageJobRequestSchema.parse({ prompt: "test", placement }),
    ).toThrow();
  });
});

describe("image ratio selection", () => {
  const ratios = ["1:1", "2:3", "16:9"];

  it("preserves Auto only for ratio-capable models, and validates fixed/custom values", () => {
    expect(imageModelSupportsAspectRatio()).toBe(true);
    expect(imageModelSupportsAspectRatio({ aspectRatios: [] })).toBe(false);
    expect(normalizeImageAspectRatioSelection("auto", ratios)).toBe("auto");
    expect(normalizeImageAspectRatioSelection("auto", [])).toBeUndefined();
    expect(normalizeImageAspectRatioSelection("portrait", ratios)).toBe("2:3");
    expect(normalizeImageAspectRatioSelection("17:10", ratios)).toBeUndefined();
    expect(
      normalizeImageAspectRatioSelection("17:10", ratios, {
        allowCustom: true,
      }),
    ).toBe("17:10");
    expect(
      normalizeImageAspectRatioSelection("17:0", ratios, { allowCustom: true }),
    ).toBeUndefined();
  });

  it("locks fixed values and only uses a candidate in Auto", () => {
    const input = { candidate: "1:1", supportsAspectRatio: true };
    expect(
      resolveImageAspectRatioSubmission({ ...input, selected: "2:3" }),
    ).toBe("2:3");
    expect(
      resolveImageAspectRatioSubmission({ ...input, selected: "auto" }),
    ).toBe("1:1");
    expect(
      resolveImageAspectRatioSubmission({
        selected: "auto",
        supportsAspectRatio: true,
      }),
    ).toBeUndefined();
    expect(
      resolveImageAspectRatioSubmission({
        ...input,
        supportsAspectRatio: false,
        selected: "auto",
      }),
    ).toBeUndefined();
  });
});
