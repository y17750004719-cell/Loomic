import { paintMask } from "@loomic/addon-runninghub/brush-mask";
import { expect, it } from "vitest";

it.each(["transparent-brush", "white-brush"] as const)(
  "paints the %s preset at the original size",
  (format) => {
    const brush = { width: 20, height: 30 } as HTMLCanvasElement;
    const commands: unknown[][] = [];
    const ctx = {
      canvas: { ...brush },
      fillStyle: "",
      globalCompositeOperation: "source-over",
      fillRect(...args: number[]) {
        commands.push([this.globalCompositeOperation, this.fillStyle, ...args]);
      },
      drawImage(...args: unknown[]) {
        commands.push([this.globalCompositeOperation, ...args]);
      },
    };
    paintMask(ctx as unknown as CanvasRenderingContext2D, brush, format);
    expect(commands).toEqual(
      format === "transparent-brush"
        ? [
            ["source-over", "white", 0, 0, 20, 30],
            ["destination-out", brush, 0, 0],
          ]
        : [
            ["source-over", brush, 0, 0],
            ["source-in", "white", 0, 0, 20, 30],
            ["destination-over", "black", 0, 0, 20, 30],
          ],
    );
    expect(() =>
      paintMask(
        ctx as unknown as CanvasRenderingContext2D,
        { ...brush, height: 20 } as HTMLCanvasElement,
        format,
      ),
    ).toThrow("尺寸");
  },
);
