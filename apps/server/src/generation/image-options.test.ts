import { calculateImageSize } from "@loomic/shared";
import { describe, expect, it } from "vitest";
import { imageOptionsSchema } from "./image-options.js";

describe("independent image size and quality", () => {
  it.each([undefined, "png", "jpg", "webp", "gif"] as const)(
    "resolves %s defaults without leaking the format into size options",
    (outputFormat) => {
      expect(imageOptionsSchema.parse({ outputFormat })).toEqual({
        quality: "high",
        resolution: outputFormat === "gif" ? "auto" : "2k",
      });
      expect(
        imageOptionsSchema.parse({
          outputFormat,
          resolution: "1k",
          quality: "medium",
        }),
      ).toEqual({
        quality: "medium",
        resolution: "1k",
      });
    },
  );
  it.each([
    "",
    "0",
    "-1",
    "NaN",
    "Infinity",
    "1:0",
    "0:1",
    "1:2:3",
    "16x9",
    "1e309",
  ])("rejects invalid custom ratio %s", (customRatio) => {
    expect(
      imageOptionsSchema.safeParse({ ratio: "custom", customRatio }).success,
    ).toBe(false);
  });
  it("rejects missing and excessively narrow custom ratios", () => {
    expect(imageOptionsSchema.safeParse({ ratio: "custom" }).success).toBe(
      false,
    );
    expect(() => calculateImageSize("custom", "1k", "100:1")).toThrow("64px");
  });
  it("rejects old qualities and v1 requests", () => {
    for (const quality of ["standard", "hd", "ultra"])
      expect(imageOptionsSchema.safeParse({ quality }).success).toBe(false);
    expect(imageOptionsSchema.safeParse({ apiVersion: "v1" }).success).toBe(
      false,
    );
  });
  it("validates custom input even when resolution is auto", () => {
    expect(calculateImageSize("wide", "auto")).toEqual({
      width: 1024,
      height: 1024,
    });
    expect(
      imageOptionsSchema.safeParse({
        ratio: "custom",
        resolution: "auto",
        customRatio: "oops",
      }).success,
    ).toBe(false);
  });
});
