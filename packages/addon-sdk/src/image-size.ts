export const MAX_IMAGE_EXPAND_DIMENSION = 4096;
export const MAX_IMAGE_EXPAND_PADDING = 16384;

export interface ImageCustomSizeBounds {
  maxEdge: number;
  maxArea: number;
  minArea?: number | undefined;
  minEdge?: number | undefined;
  minRatio?: number | undefined;
  maxRatio?: number | undefined;
  align?: number | undefined;
}

export function fitRegionSizeToBounds(
  width: number,
  height: number,
  {
    maxEdge,
    maxArea,
    minArea = 0,
    minEdge = 1,
    minRatio = 0,
    maxRatio = Number.POSITIVE_INFINITY,
    align = 16,
  }: ImageCustomSizeBounds,
): { width: number; height: number } | undefined {
  const ratio = width / height;
  if (
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(ratio) ||
    ratio < minRatio ||
    ratio > maxRatio
  )
    return;

  const scale = Math.min(
    maxEdge / Math.max(width, height),
    Math.sqrt(maxArea / (width * height)),
  );
  const minimum = Math.ceil(minEdge / align);
  if (scale * Math.min(width, height) < (minimum * align) / 2) return;
  const idealHeight =
    height *
    Math.min(
      scale,
      Math.max(
        1,
        (minimum * align) / Math.min(width, height),
        Math.sqrt(minArea / (width * height)),
      ),
    );
  let best: { width: number; height: number } | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (let units = minimum; units * align <= maxEdge; units++) {
    const h = units * align;
    const minWidth = Math.max(
      minimum,
      Math.ceil(Math.max(h * minRatio, minArea / h) / align),
    );
    const maxWidth = Math.floor(
      Math.min(maxEdge, h * maxRatio, maxArea / h) / align,
    );
    if (minWidth > maxWidth) continue;
    const w =
      Math.min(maxWidth, Math.max(minWidth, Math.round((h * ratio) / align))) *
      align;
    const error = Math.hypot(
      Math.log(w / (idealHeight * ratio)),
      Math.log(h / idealHeight),
    );
    if (error < distance) {
      best = { width: w, height: h };
      distance = error;
    }
  }
  return best;
}

export function pickNearestAspectRatio(
  width: number,
  height: number,
  supported: readonly string[],
): string {
  let nearest = supported[0] ?? "1:1";
  let distance = Number.POSITIVE_INFINITY;
  for (const ratio of supported) {
    const [w = 0, h = 0] = ratio.split(":").map(Number);
    const error = Math.abs(Math.log(w / h / (width / height)));
    if (error < distance) {
      distance = error;
      nearest = ratio;
    }
  }
  return nearest;
}

export function pickRegionResolution(
  width: number,
  height: number,
  supported: readonly string[],
): string | undefined {
  if (!supported.length) return undefined;
  const edge = Math.max(width, height);
  const target = edge <= 1536 ? 1 : edge <= 2048 ? 2 : 3;
  const levels = ["0.5k", "1k", "2k", "4k"];
  let nearest: string | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (const [index, level] of levels.entries()) {
    const error = Math.abs(index - target);
    if (supported.includes(level) && error < distance) {
      distance = error;
      nearest = level;
    }
  }
  return nearest ?? (supported.includes("auto") ? "auto" : supported.at(0));
}
