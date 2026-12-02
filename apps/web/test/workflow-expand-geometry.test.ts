import {
  computeContainedImageRect,
  computeExpandPads,
  emptyExpandPads,
  expandOutputSize,
  expandPresets,
  expandScale,
  expandedImageRect,
} from "@/components/workflow/utils/expand-geometry";
import { expect, it } from "vitest";

it("fits all 12 presets with symmetric padding and keeps the source at 1x in free mode", () => {
  expect(expandPresets.map((group) => group.length)).toEqual([7, 5]);
  expect(expandScale).toEqual({ min: 1, max: 3, step: 0.1 });
  expect(computeExpandPads(820, 312, 0, 3)).toEqual(emptyExpandPads);
  expect(computeExpandPads(820, 312, -1, 1)).toEqual(emptyExpandPads);
  for (const preset of expandPresets.flat().filter((item) => item.ratio > 0)) {
    const padding = computeExpandPads(820, 312, preset.ratio, 1.6);
    expect(padding.left).toBe(padding.right);
    expect(padding.top).toBe(padding.bottom);
    const { outW, outH } = expandOutputSize(820, 312, padding);
    expect(outW / outH).toBeCloseTo(preset.ratio, 2);
  }
  expect(computeExpandPads(820, 312, -1, 3)).toEqual({
    left: 820,
    top: 312,
    right: 820,
    bottom: 312,
  });
});

it("uses the object-contain rectangle for screen scaling and flags only dimensions beyond 4096 px", () => {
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
  expect(
    expandOutputSize(4066, 4000, { ...emptyExpandPads, left: 30 }),
  ).toMatchObject({ outW: 4096, hasPadding: true, tooBig: false });
  expect(
    expandOutputSize(4067, 4000, { ...emptyExpandPads, left: 30 }).tooBig,
  ).toBe(true);
});
