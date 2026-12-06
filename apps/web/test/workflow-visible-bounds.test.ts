import { describe, expect, it } from "vitest";
import { computeCanvasVisibleBounds } from "../src/components/workflow/utils/visible-bounds";

describe("computeCanvasVisibleBounds", () => {
  it("converts the current viewport to flow coordinates and subtracts the sidebar", () => {
    expect(
      computeCanvasVisibleBounds(
        { x: -200, y: -100, zoom: 0.5 },
        1400,
        800,
        400,
      ),
    ).toEqual({ x: 400, y: 200, width: 2000, height: 1600 });
  });

  it("rejects invalid geometry", () => {
    expect(
      computeCanvasVisibleBounds({ x: 0, y: 0, zoom: 0 }, 1000, 800),
    ).toBeUndefined();
    expect(
      computeCanvasVisibleBounds({ x: 0, y: 0, zoom: 1 }, 400, 800, 400),
    ).toBeUndefined();
    expect(
      computeCanvasVisibleBounds(
        { x: 0, y: 0, zoom: 1 },
        Number.POSITIVE_INFINITY,
        800,
      ),
    ).toBeUndefined();
  });

  it.each([
    { zoom: 1, expected: { x: -150, y: 75, width: 1200, height: 750 } },
    { zoom: 1.5, expected: { x: -100, y: 50, width: 800, height: 500 } },
  ])(
    "uses the whole canvas at zoom $zoom with the sidebar closed",
    ({ zoom, expected }) => {
      expect(
        computeCanvasVisibleBounds({ x: 150, y: -75, zoom }, 1200, 750),
      ).toEqual(expected);
    },
  );
});
