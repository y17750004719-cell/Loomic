import { describe, expect, it } from "vitest";
import { zhenzhenImageRequestSchema } from "../../../addons/zhenzhen/server/image-schema.js";
const model = "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst";

describe("ZHENZHEN image parameter boundary", () => {
  it("parses canonical GIF settings", () => {
    expect(
      zhenzhenImageRequestSchema.parse({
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
    expect(zhenzhenImageRequestSchema.parse({ model })).toMatchObject({
      resolution: "2k",
      quality: "high",
    });
    expect(
      zhenzhenImageRequestSchema.parse({ model, outputFormat: "gif" })
        .resolution,
    ).toBe("auto");
    expect(
      zhenzhenImageRequestSchema.parse({
        model,
        aspectRatio: "5:4",
        quality: "max",
        inputImages: Array(16).fill("https://cdn/ref.png"),
      }),
    ).toMatchObject({ aspectRatio: "5:4", quality: "max" });
    expect(() =>
      zhenzhenImageRequestSchema.parse({
        model,
        inputImages: Array(17).fill("https://cdn/ref.png"),
      }),
    ).toThrow("16 reference");
    const nano = "ZHENZHEN/z-image:zhenzhen-image-nb-2";
    expect(
      zhenzhenImageRequestSchema.parse({
        model: nano,
        resolution: "0.5k",
        aspectRatio: "8:1",
      }).resolution,
    ).toBe("0.5k");
    expect(() =>
      zhenzhenImageRequestSchema.parse({
        model: nano,
        inputImages: Array(15).fill("https://cdn/ref.png"),
      }),
    ).toThrow("14 reference");
    expect(
      zhenzhenImageRequestSchema.parse({
        model: "ZHENZHEN/z-image:zhenzhen-image-nb-flash",
      }).resolution,
    ).toBe("1k");
  });
  it("validates canonical exact pixel sizes", () => {
    expect(
      zhenzhenImageRequestSchema.parse({
        model,
        size: "1600x1200",
      }),
    ).toHaveProperty("size", "1600x1200");
    for (const size of ["1601x1200", "4096x1024", "0x0"])
      expect(() =>
        zhenzhenImageRequestSchema.parse({
          model,
          size,
        }),
      ).toThrow();
    expect(() =>
      zhenzhenImageRequestSchema.parse({
        model,
        outputFormat: "gif",
        size: "16:9",
      }),
    ).toThrow();
  });
});
