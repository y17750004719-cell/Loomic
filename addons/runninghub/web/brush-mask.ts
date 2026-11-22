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
  if (format === "transparent-brush") {
    target.fillStyle = "white";
    target.fillRect(0, 0, brush.width, brush.height);
    target.globalCompositeOperation = "destination-out";
    target.drawImage(brush, 0, 0);
    return;
  }
  target.drawImage(brush, 0, 0);
  target.globalCompositeOperation = "source-in";
  target.fillStyle = "white";
  target.fillRect(0, 0, brush.width, brush.height);
  target.globalCompositeOperation = "destination-over";
  target.fillStyle = "black";
  target.fillRect(0, 0, brush.width, brush.height);
}
