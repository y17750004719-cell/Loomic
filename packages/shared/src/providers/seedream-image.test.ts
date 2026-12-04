import { describe, expect, it } from "vitest";
import {
  SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS,
  calculateSeedreamImageSize,
  getSeedreamImageCapabilities,
  isSeedream55Model,
} from "./seedream-image.js";

describe("Seedream 5.5 image contract", () => {
  it.each([
    "seedream-v5.5",
    "seedream-v5-pro",
    "seedream-5.5",
    "seedream-5-5-261028",
    "doubao-seedream-5-5",
    "relay/images: SEEDREAM-5.5",
  ])("recognizes %s", (model) => expect(isSeedream55Model(model)).toBe(true));

  it.each([
    "seedream-5-0",
    "seedream-5-lite",
    "seedream-4.5",
    "seedream-v5.5-turbo",
    "foo-seedream-5.5",
  ])("rejects unverified model %s", (model) =>
    expect(isSeedream55Model(model)).toBe(false),
  );

  it("declares only the verified public capabilities", () => {
    expect(getSeedreamImageCapabilities("seedream-v5.5")).toEqual({
      outputFormats: ["png", "jpg"],
      qualities: [],
      resolutions: ["1k", "1.5k", "2k", "auto"],
      defaultResolution: "2k",
      requestFields: ["size", "output_format", "background"],
      inputModes: ["text-to-image", "image-to-image"],
      maxInputImages: 10,
      maxOutputs: 1,
      transparentBackground: true,
      backgrounds: ["auto", "opaque", "transparent"],
      supportsCustomSize: true,
      customSize: SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS,
    });
  });

  it.each([
    ["1k", "1:1"],
    ["1.5k", "16:9"],
    ["2k", "4:3"],
  ] as const)("calculates a valid %s %s size", (resolution, aspectRatio) => {
    const result = calculateSeedreamImageSize({
      model: "seedream-v5.5",
      resolution,
      aspectRatio,
    });
    expect(result.width % 16).toBe(0);
    expect(result.height % 16).toBe(0);
    expect(result.width * result.height).toBeGreaterThanOrEqual(921_600);
    expect(result.width * result.height).toBeLessThanOrEqual(4_624_220);
  });

  it("raises a 1K ultrawide request above the minimum pixel floor", () => {
    const result = calculateSeedreamImageSize({
      model: "seedream-v5.5",
      resolution: "1k",
      aspectRatio: "21:9",
    });
    expect(result.width * result.height).toBeGreaterThanOrEqual(921_600);
  });

  it.each(["800x600", "2560x2048", "4097x240", "4096x128"])(
    "rejects invalid explicit size %s",
    (size) =>
      expect(() =>
        calculateSeedreamImageSize({ model: "seedream-v5.5", size }),
      ).toThrow(),
  );

  it.each([
    ["1k", "1K"],
    ["1.5k", "1.5K"],
    ["2k", "2K"],
  ] as const)("keeps provider framing resolution %s", (resolution, size) => {
    expect(
      calculateSeedreamImageSize({
        model: "seedream-v5.5",
        resolution,
        aspectRatioMode: "provider",
      }),
    ).toMatchObject({ size });
  });

  it("omits provider size when resolution is automatic", () => {
    expect(
      calculateSeedreamImageSize({
        model: "seedream-v5.5",
        resolution: "auto",
        aspectRatioMode: "provider",
      }),
    ).toMatchObject({ size: "auto" });
  });
});
