import sharp from "sharp";
import { MAX_IMAGE_EXPAND_DIMENSION } from "./image-size.js";
import type { ImageExpandPadding, ImageRegion } from "./index.js";

const maxPixels = 24_000_000;

export class ImageExpandInputError extends Error {
  readonly code = "invalid_input";

  constructor(message = "扩图原图无法读取或解码。") {
    super(message);
  }
}

export function createTransparentEditMask(
  region: ImageRegion,
): Promise<Buffer> {
  // Transparent pixels mark the edit; opaque white preserves the source.
  const rgba = Buffer.alloc(region.selection.length * 4, 255);
  for (let index = 0; index < region.selection.length; index++) {
    if ((region.selection[index] ?? 0) > 0) rgba[index * 4 + 3] = 0;
  }
  return sharp(rgba, {
    raw: { width: region.width, height: region.height, channels: 4 },
  })
    .png()
    .toBuffer();
}

export async function validateExpandAssets(
  original: Buffer,
  expand: ImageExpandPadding,
) {
  const sides = [expand.left, expand.top, expand.right, expand.bottom];
  if (
    sides.some((value) => !Number.isInteger(value) || value < 0) ||
    !sides.some(Boolean)
  )
    throw new ImageExpandInputError("请指定至少一边的扩展像素。");
  const {
    autoOrient: { width: iw, height: ih },
  } = await sharp(original, { limitInputPixels: maxPixels }).metadata();
  const width = iw + expand.left + expand.right;
  const height = ih + expand.top + expand.bottom;
  if (
    Math.max(width, height) > MAX_IMAGE_EXPAND_DIMENSION ||
    width * height > maxPixels
  )
    throw new ImageExpandInputError("扩图输出尺寸不能超过 4096×4096 像素。");
  return { iw, ih, width, height };
}

export async function buildExpandAssets(
  original: Buffer,
  expand: ImageExpandPadding,
) {
  const { iw, ih, width, height } = await validateExpandAssets(
    original,
    expand,
  );
  const clean = await sharp(original, { limitInputPixels: maxPixels })
    .rotate()
    .ensureAlpha()
    .extend({ ...expand, background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .png()
    .toBuffer();
  const alpha = Buffer.alloc(width * height, 255);
  for (let y = expand.top; y < expand.top + ih; y++) {
    const start = y * width + expand.left;
    alpha.fill(0, start, start + iw);
  }
  return { clean, alpha, width, height };
}
