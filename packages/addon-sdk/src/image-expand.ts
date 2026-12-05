import sharp from "sharp";
import {
  MAX_IMAGE_EXPAND_DIMENSION,
  MAX_IMAGE_EXPAND_PADDING,
} from "./image-size.js";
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

type ExpandOptions = { maxEdge?: number };

function scaleAxis(
  source: number,
  before: number,
  after: number,
  scale: number,
) {
  const total = Math.round((source + before + after) * scale);
  const minBefore = Number(before > 0);
  const minAfter = Number(after > 0);
  const image = Math.min(
    Math.round(source * scale),
    total - minBefore - minAfter,
  );
  const padding = total - image;
  const leading =
    before === 0
      ? 0
      : after === 0
        ? padding
        : Math.min(
            padding - minAfter,
            Math.max(minBefore, Math.round(before * scale)),
          );
  return { total, image, before: leading, after: padding - leading };
}

export async function validateExpandAssets(
  original: Buffer,
  expand: ImageExpandPadding,
  options?: ExpandOptions,
) {
  const sides = [expand.left, expand.top, expand.right, expand.bottom];
  if (
    sides.some((value) => !Number.isInteger(value) || value < 0) ||
    !sides.some(Boolean)
  )
    throw new ImageExpandInputError("请指定至少一边的扩展像素。");
  if (sides.some((value) => value > MAX_IMAGE_EXPAND_PADDING))
    throw new ImageExpandInputError("单边扩展不能超过 16384 像素。");

  const {
    autoOrient: { width: iw, height: ih },
  } = await sharp(original, { limitInputPixels: maxPixels })
    .metadata()
    .catch((error: unknown) => {
      throw new ImageExpandInputError(
        error instanceof Error &&
          error.message === "Input image exceeds pixel limit"
          ? "扩图原图不能超过 2400 万像素。"
          : undefined,
      );
    });
  if (Math.min(iw, ih) < 16)
    throw new ImageExpandInputError("原图尺寸过小，每边至少需要 16 像素。");
  const rawW = iw + expand.left + expand.right;
  const rawH = ih + expand.top + expand.bottom;
  if (Math.max(rawW / rawH, rawH / rawW) > 10)
    throw new ImageExpandInputError("扩图画布宽高比不能超过 10:1。");

  const targetMaxEdge = Math.min(
    MAX_IMAGE_EXPAND_DIMENSION,
    Math.max(1, Math.round(options?.maxEdge ?? MAX_IMAGE_EXPAND_DIMENSION)),
  );
  const scale = Math.min(
    1,
    targetMaxEdge / Math.max(rawW, rawH),
    Math.sqrt(maxPixels / (rawW * rawH)),
  );
  const x = scaleAxis(iw, expand.left, expand.right, scale);
  const y = scaleAxis(ih, expand.top, expand.bottom, scale);
  if (!(Math.min(x.image, y.image) >= 16))
    throw new ImageExpandInputError(
      "缩放后的原图每边至少需要 16 像素，请缩小扩展范围。",
    );

  return {
    iw,
    ih,
    width: x.total,
    height: y.total,
    scaledIw: x.image,
    scaledIh: y.image,
    scaledExpand: {
      left: x.before,
      right: x.after,
      top: y.before,
      bottom: y.after,
    },
  };
}

export async function buildExpandAssets(
  original: Buffer,
  expand: ImageExpandPadding,
  options?: ExpandOptions,
) {
  const { iw, ih, width, height, scaledIw, scaledIh, scaledExpand } =
    await validateExpandAssets(original, expand, options);
  const image = sharp(original, { limitInputPixels: maxPixels })
    .rotate()
    .ensureAlpha();
  if (scaledIw !== iw || scaledIh !== ih)
    image.resize(scaledIw, scaledIh, { fit: "fill" });
  const clean = await image
    .extend({
      ...scaledExpand,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    })
    .png()
    .toBuffer();
  const alpha = Buffer.alloc(width * height, 255);
  for (let y = scaledExpand.top; y < scaledExpand.top + scaledIh; y++) {
    const start = y * width + scaledExpand.left;
    alpha.fill(0, start, start + scaledIw);
  }
  return { clean, alpha, width, height };
}
