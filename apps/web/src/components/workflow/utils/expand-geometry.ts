import {
  type ImageExpandPadding,
  MAX_IMAGE_EXPAND_DIMENSION,
} from "@loomic/shared";

export const expandPresets = [
  [
    { id: "free", label: "自由", ratio: 0 },
    { id: "original", label: "原始比例", ratio: -1 },
    { id: "square", label: "正方形", ratio: 1, detail: "1:1" },
    { id: "landscape", label: "横版", ratio: 16 / 9, detail: "16:9" },
    { id: "portrait", label: "竖版", ratio: 9 / 16, detail: "9:16" },
    { id: "4:3", label: "4:3", ratio: 4 / 3 },
    { id: "3:4", label: "3:4", ratio: 3 / 4 },
  ],
  [
    { id: "social-post", label: "帖子", ratio: 4 / 5, detail: "4:5" },
    { id: "social-story", label: "快拍", ratio: 9 / 16, detail: "9:16" },
    {
      id: "social-cover",
      label: "封面照片",
      ratio: 820 / 312,
      detail: "820:312",
    },
    { id: "social-avatar", label: "头像", ratio: 1, detail: "1:1" },
    { id: "social-thumbnail", label: "封面图", ratio: 16 / 9, detail: "16:9" },
  ],
] as const;
export type ExpandPresetId = (typeof expandPresets)[number][number]["id"];
export type ExpandSide = keyof ImageExpandPadding;
export const expandScale = { min: 1, max: 3, step: 0.1 };
export const emptyExpandPads: ImageExpandPadding = {
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
};
export type ExpandFrame = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export function computeExpandPads(
  width: number,
  height: number,
  ratio: number,
  scale: number,
): ImageExpandPadding {
  if (width <= 0 || height <= 0 || ratio === 0) return emptyExpandPads;
  const target = ratio < 0 ? width / height : ratio;
  const x = Math.round((Math.max(width, height * target) * scale - width) / 2);
  const y = Math.round((Math.max(height, width / target) * scale - height) / 2);
  return { left: x, right: x, top: y, bottom: y };
}

export function computeContainedImageRect(
  frame: ExpandFrame,
  width: number,
  height: number,
) {
  const scale = Math.min(frame.width / width, frame.height / height);
  const w = width * scale;
  const h = height * scale;
  return {
    left: frame.left + (frame.width - w) / 2,
    top: frame.top + (frame.height - h) / 2,
    width: w,
    height: h,
    scale,
  };
}

export function expandedImageRect(
  image: ExpandFrame,
  pads: ImageExpandPadding,
  scale: number,
): ExpandFrame {
  return {
    left: image.left - pads.left * scale,
    top: image.top - pads.top * scale,
    width: image.width + (pads.left + pads.right) * scale,
    height: image.height + (pads.top + pads.bottom) * scale,
  };
}

export function expandOutputSize(
  width: number,
  height: number,
  pads: ImageExpandPadding,
) {
  const outW = width + pads.left + pads.right;
  const outH = height + pads.top + pads.bottom;
  return {
    outW,
    outH,
    hasPadding: outW > width || outH > height,
    tooBig: Math.max(outW, outH) > MAX_IMAGE_EXPAND_DIMENSION,
  };
}
