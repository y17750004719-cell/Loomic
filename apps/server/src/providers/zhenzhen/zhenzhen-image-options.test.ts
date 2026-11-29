import { describe, expect, it } from "vitest";
import { parseImageRequestOptions } from "../../generation/image-request.js";
import { zhenzhenImageRequestSchema } from "./zhenzhen-image-options.js";
const model = "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst";

describe("ZHENZHEN image parameter boundary", () => {
  it("parses canonical GIF settings", () => {
    expect(
      parseImageRequestOptions({
        model,
        outputFormat: "gif",
        quality: "max",
        frameCount: 4,
        frameDurationMs: 3000,
      }),
    ).toMatchObject({
      quality: "max",
      frameCount: 4,
      frameDurationMs: 3000,
    });
  });
  it.each([
    { quality: "ultra" },
    { frameDurationMs: 25 },
    { frameCount: 17 },
    { unknown: true },
    { outputCompression: 30 },
    { complexity: "low" },
  ])("rejects invalid GIF options %j", (zhenzhen) => {
    expect(
      zhenzhenImageRequestSchema.safeParse({
        model,
        outputFormat: "gif",
        ...zhenzhen,
      }).success,
    ).toBe(false);
  });
  it("owns defaults, native ratios/resolutions and model reference limits", () => {
    expect(parseImageRequestOptions({ model })).toMatchObject({
      resolution: "2k",
      quality: "high",
    });
    expect(
      parseImageRequestOptions({ model, outputFormat: "gif" }).resolution,
    ).toBe("auto");
    expect(
      parseImageRequestOptions({
        model,
        aspectRatio: "5:4",
        quality: "max",
        inputImages: Array(16).fill("https://cdn/ref.png"),
      }),
    ).toMatchObject({ aspectRatio: "5:4", quality: "max" });
    expect(() =>
      parseImageRequestOptions({
        model,
        inputImages: Array(17).fill("https://cdn/ref.png"),
      }),
    ).toThrow("16 reference");
    const nano = "ZHENZHEN/z-image:zhenzhen-image-nb-2";
    expect(
      parseImageRequestOptions({
        model: nano,
        resolution: "0.5k",
        aspectRatio: "8:1",
      }).resolution,
    ).toBe("0.5k");
    expect(() =>
      parseImageRequestOptions({
        model: nano,
        inputImages: Array(15).fill("https://cdn/ref.png"),
      }),
    ).toThrow("14 reference");
    expect(() =>
      parseImageRequestOptions({
        model: "custom:gpt-image-2",
        resolution: "0.5k",
      }),
    ).toThrow();
    expect(() =>
      parseImageRequestOptions({ model: "custom:gpt-image-2", quality: "max" }),
    ).toThrow();
    expect(
      parseImageRequestOptions({
        model: "ZHENZHEN/z-image:zhenzhen-image-nb-flash",
      }).resolution,
    ).toBe("1k");
  });
  it("validates canonical exact pixel sizes", () => {
    expect(
      parseImageRequestOptions({
        model,
        size: "1600x1200",
      }),
    ).toHaveProperty("size", "1600x1200");
    for (const size of ["1601x1200", "4096x1024", "0x0"])
      expect(() =>
        parseImageRequestOptions({
          model,
          size,
        }),
      ).toThrow();
    expect(() =>
      parseImageRequestOptions({
        model,
        outputFormat: "gif",
        size: "16:9",
      }),
    ).toThrow();
  });
});
