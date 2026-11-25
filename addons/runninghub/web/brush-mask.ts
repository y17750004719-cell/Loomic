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
    checkEraseSelection(target, brush, true);
    return;
  }
  target.drawImage(brush, 0, 0);
  if (format === "binary-white-brush") {
    const mask = target.getImageData(0, 0, brush.width, brush.height);
    let hasWhite = false;
    for (let i = 0; i < mask.data.length; i += 4) {
      const value = (mask.data[i + 3] ?? 0) >= 128 ? 255 : 0;
      hasWhite ||= value === 255;
      mask.data[i] = value;
      mask.data[i + 1] = value;
      mask.data[i + 2] = value;
      mask.data[i + 3] = 255;
    }
    if (!hasWhite)
      throw new Error("重绘蒙版没有白色选区，请先涂抹需要重绘的区域。");
    target.putImageData(mask, 0, 0);
    return;
  }
  target.globalCompositeOperation = "source-in";
  target.fillStyle = "white";
  target.fillRect(0, 0, brush.width, brush.height);
  target.globalCompositeOperation = "destination-over";
  target.fillStyle = "black";
  target.fillRect(0, 0, brush.width, brush.height);
  checkEraseSelection(target, brush, false);
}

function checkEraseSelection(
  target: CanvasRenderingContext2D,
  brush: HTMLCanvasElement,
  transparent: boolean,
) {
  const { data } = target.getImageData(0, 0, brush.width, brush.height);
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] ?? 0;
    if (
      transparent
        ? alpha < 255
        : alpha > 0 && Boolean(data[i] || data[i + 1] || data[i + 2])
    )
      return;
  }
  throw new Error("擦除蒙版没有有效选区，请先涂抹需要擦除的区域。");
}
