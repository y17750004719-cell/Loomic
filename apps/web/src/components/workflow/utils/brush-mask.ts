export function paintMask(
  target: CanvasRenderingContext2D,
  brush: HTMLCanvasElement,
  format: "transparent-brush" | "white-brush",
) {
  if (
    target.canvas.width !== brush.width ||
    target.canvas.height !== brush.height
  )
    throw new Error("蒙版尺寸必须与原图一致。");
  target.fillStyle = format === "transparent-brush" ? "white" : "black";
  target.fillRect(0, 0, brush.width, brush.height);
  target.globalCompositeOperation =
    format === "transparent-brush" ? "destination-out" : "source-over";
  target.drawImage(brush, 0, 0);
}
