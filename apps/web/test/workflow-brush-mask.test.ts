import { paintMask } from "@/components/workflow/utils/brush-mask";
import { expect, it } from "vitest";

it.each([
  ["transparent-brush", "white", "destination-out"],
  ["white-brush", "black", "source-over"],
] as const)(
  "paints the %s preset at the original size",
  (format, color, mode) => {
    const brush = { width: 20, height: 30 } as HTMLCanvasElement;
    const commands: unknown[][] = [];
    const ctx = {
      canvas: { ...brush },
      fillStyle: "",
      globalCompositeOperation: "source-over",
      fillRect(...args: number[]) {
        commands.push([this.fillStyle, ...args]);
      },
      drawImage(...args: unknown[]) {
        commands.push([this.globalCompositeOperation, ...args]);
      },
    };
    paintMask(ctx as unknown as CanvasRenderingContext2D, brush, format);
    expect(commands).toEqual([
      [color, 0, 0, 20, 30],
      [mode, brush, 0, 0],
    ]);
    expect(() =>
      paintMask(
        ctx as unknown as CanvasRenderingContext2D,
        { ...brush, height: 20 } as HTMLCanvasElement,
        format,
      ),
    ).toThrow("尺寸");
  },
);
