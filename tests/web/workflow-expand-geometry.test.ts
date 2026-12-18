import {
  computeContainedImageRect,
  computeExpandPads,
  emptyExpandPads,
  expandOutputSize,
  expandPresets,
  expandedImageRect,
} from "@/components/workflow/utils/expand-geometry";
import { expect, it } from "vitest";

it("fits all 15 presets with symmetric padding and keeps the original ratio flush", () => {
  expect(expandPresets.filter((item) => item.group === "general")).toHaveLength(
    10,
  );
  expect(expandPresets.filter((item) => item.group === "social")).toHaveLength(
    5,
  );
  expect(computeExpandPads(820, 312, 0)).toEqual(emptyExpandPads);
  for (const preset of expandPresets.filter((item) => item.ratio > 0)) {
    const padding = computeExpandPads(820, 312, preset.ratio);
    expect(padding.left).toBe(padding.right);
    expect(padding.top).toBe(padding.bottom);
    const { outW, outH } = expandOutputSize(820, 312, padding);
    expect(outW / outH).toBeCloseTo(preset.ratio, 2);
  }
});

it("uses the object-contain rectangle for screen scaling", () => {
  const image = computeContainedImageRect(
    { left: 30, top: 50, width: 400, height: 400 },
    2000,
    1000,
  );
  expect(image).toEqual({
    left: 30,
    top: 150,
    width: 400,
    height: 200,
    scale: 0.2,
  });
  const pads = { left: 30, top: 50, right: 70, bottom: 10 };
  expect(expandedImageRect(image, pads, image.scale)).toEqual({
    left: 24,
    top: 140,
    width: 420,
    height: 212,
  });
});

it("allows large preset compositions and flags only extreme padding or ratios", () => {
  for (const [width, height] of [
    [2496, 1664],
    [4096, 2732],
  ] as const) {
    for (const ratio of [9 / 16, 820 / 312]) {
      const size = expandOutputSize(
        width,
        height,
        computeExpandPads(width, height, ratio),
      );
      expect(size).toMatchObject({ hasPadding: true, tooBig: false });
      expect(size.outW / size.outH).toBeCloseTo(ratio, 2);
    }
  }

  expect(
    expandOutputSize(4000, 4000, { ...emptyExpandPads, left: 16385 }).tooBig,
  ).toBe(true);
  expect(
    expandOutputSize(800, 400, { ...emptyExpandPads, right: 3201 }).tooBig,
  ).toBe(true);
});
