export function paintMask(
  target: CanvasRenderingContext2D,
  brush: HTMLCanvasElement,
  format: "transparent-brush" | "white-brush" | "binary-white-brush",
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
  if (format === "binary-white-brush") {
    const mask = target.getImageData(0, 0, brush.width, brush.height);
    for (let i = 0; i < mask.data.length; i += 4) {
      const value = (mask.data[i + 3] ?? 0) >= 128 ? 255 : 0;
      mask.data[i] = value;
      mask.data[i + 1] = value;
      mask.data[i + 2] = value;
      mask.data[i + 3] = 255;
    }
    target.putImageData(mask, 0, 0);
    return;
  }
  target.globalCompositeOperation = "source-in";
  target.fillStyle = "white";
  target.fillRect(0, 0, brush.width, brush.height);
  target.globalCompositeOperation = "destination-over";
  target.fillStyle = "black";
  target.fillRect(0, 0, brush.width, brush.height);
}
