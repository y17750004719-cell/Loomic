import { describe, expect, it } from "vitest";
import { imageOutputOptionsSchema } from "../../generation/image-options.js";
import { parseImageRequestOptions } from "../../generation/image-request.js";
import { zhenzhenImageRequestSchema } from "./zhenzhen-image-options.js";
const model = "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst";

describe("ZHENZHEN image parameter boundary", () => {
  it("normalizes legacy shared fields and retains vendor-owned size", () => {
    expect(
      parseImageRequestOptions({
        model,
        outputFormat: "gif",
        providerOptions: {
          zhenzhen: { quality: "max", frameCount: 4, frameDurationMs: 3000 },
        },
      }),
    ).toMatchObject({
      quality: "max",
      frameCount: 4,
      frameDurationMs: 3000,
    });
    const legacy = imageOutputOptionsSchema.safeParse({
      outputFormat: "gif",
      providerOptions: { openai: { frameCount: 4, frameDurationMs: 3000 } },
    });
    expect(legacy.success).toBe(true);
    if (legacy.success)
      expect(legacy.data).toMatchObject({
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
        providerOptions: { zhenzhen },
      }).success,
    ).toBe(false);
  });
  it("does not accept ZHENZHEN-only settings in the OpenAI options schema", () => {
    expect(
      imageOutputOptionsSchema.safeParse({
        providerOptions: {
          openai: { size: "1024x1024" },
          zhenzhen: { size: "1:1" },
        },
      }).success,
    ).toBe(false);
  });
  it("owns defaults, native ratios/resolutions and model reference limits", () => {
    expect(parseImageRequestOptions({ model })).toMatchObject({
      ratio: "square",
      resolution: "2k",
      quality: "high",
    });
    expect(
      parseImageRequestOptions({ model, outputFormat: "gif" }).resolution,
    ).toBe("auto");
    expect(
      parseImageRequestOptions({
        model,
        ratio: "5:4",
        quality: "max",
        inputImages: Array(16).fill("https://cdn/ref.png"),
      }),
    ).toMatchObject({ ratio: "5:4", quality: "max" });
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
        ratio: "8:1",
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
  it("validates native sizes independently and keeps unknown namespaces out", () => {
    expect(
      parseImageRequestOptions({
        model,
        providerOptions: { zhenzhen: { size: "1600x1200" } },
      }),
    ).toHaveProperty("providerOptions.zhenzhen.size", "1600x1200");
    for (const size of ["1601x1200", "4096x1024", "0x0"])
      expect(() =>
        parseImageRequestOptions({
          model,
          providerOptions: { zhenzhen: { size } },
        }),
      ).toThrow();
    expect(() =>
      parseImageRequestOptions({
        model,
        outputFormat: "gif",
        providerOptions: { zhenzhen: { size: "16:9" } },
      }),
    ).toThrow("exact pixels");
    expect(() =>
      parseImageRequestOptions({ model, providerOptions: { other: {} } }),
    ).toThrow();
  });
});
