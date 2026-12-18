import { expect, it, vi } from "vitest";
import { paintMask } from "../../../../addons/runninghub/web/brush-mask";

it.each([
  ["transparent-brush", [255, 255, 255, 0], [255, 255, 255, 255]],
  ["white-brush", [255, 255, 255, 255], [0, 0, 0, 255]],
  ["binary-white-brush", [255, 0, 255, 128], [255, 0, 255, 127]],
] as const)("validates converted %s pixels", (format, selected, empty) => {
  const canvas = { width: 1, height: 1 } as HTMLCanvasElement;
  const data = new Uint8ClampedArray(selected);
  const context = {
    canvas,
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    getImageData: () => ({ data }),
    putImageData: vi.fn(),
  };
  const target = context as unknown as CanvasRenderingContext2D;
  paintMask(target, canvas, format);
  expect(context.drawImage).toHaveBeenCalledExactlyOnceWith(canvas, 0, 0);
  if (format === "binary-white-brush") {
    expect(Array.from(data)).toEqual([255, 255, 255, 255]);
    expect(context.putImageData).toHaveBeenCalledTimes(1);
  }
  data.set(empty);
  expect(() => paintMask(target, canvas, format)).toThrow("选区");
});
