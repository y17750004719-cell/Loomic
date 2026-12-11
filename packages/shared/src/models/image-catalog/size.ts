import {
  type ImageCustomSizeBounds,
  fitRegionSizeToBounds,
  parseImageRatio,
} from "../../image-generation.js";
import type { ImageSizeStrategy } from "./types.js";

export type CustomBoundsStrategy = Extract<
  ImageSizeStrategy,
  { kind: "custom-bounds" }
>;
export type TargetAreaStrategy = Extract<
  CustomBoundsStrategy,
  { fitMode: "target-area" }
>;
const OPENAI_EXPLICIT_SIZE_ERROR = "OpenAI size 应为 auto 或 WIDTHxHEIGHT。";

export function parseExplicitImageSize(
  size: string,
  error = OPENAI_EXPLICIT_SIZE_ERROR,
) {
  const match = /^(\d+)x(\d+)$/.exec(size);
  if (!match) throw new Error(error);
  return { width: Number(match[1]), height: Number(match[2]) };
}

function validateBounds(
  { width, height }: { width: number; height: number },
  {
    align = 1,
    minEdge = 1,
    maxEdge,
    minArea = 0,
    maxArea,
    minRatio = 0,
    maxRatio = Number.POSITIVE_INFINITY,
  }: ImageCustomSizeBounds,
  error: string,
  ratio = width / height,
) {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width % align !== 0 ||
    height % align !== 0 ||
    Math.min(width, height) < minEdge ||
    Math.max(width, height) > maxEdge ||
    width * height < minArea ||
    width * height > maxArea ||
    ratio < minRatio ||
    ratio > maxRatio
  )
    throw new Error(error);
}

export function parseTargetAreaSize(
  size: string,
  strategy: TargetAreaStrategy,
) {
  const dimensions = parseExplicitImageSize(
    size.trim().toLowerCase(),
    strategy.explicitSizeErrorMessage,
  );
  validateBounds(dimensions, strategy.bounds, strategy.errorMessage);
  return dimensions;
}

export function fitTargetAreaSize(
  aspectRatio: string,
  resolution: string,
  strategy: TargetAreaStrategy,
) {
  const area = strategy.targetAreas[resolution];
  const ratio = parseImageRatio(aspectRatio);
  const fitted =
    area === undefined
      ? undefined
      : fitRegionSizeToBounds(
          Math.sqrt(area * ratio),
          Math.sqrt(area / ratio),
          strategy.bounds,
        );
  if (!fitted)
    throw new Error(strategy.fitErrorMessage ?? strategy.errorMessage);
  validateBounds(fitted, strategy.bounds, strategy.errorMessage);
  return fitted;
}

export function constrainGridSize(
  dimensions: { width: number; height: number },
  strategy: CustomBoundsStrategy,
  explicitSize: boolean,
  aspectRatio: string,
) {
  const { bounds } = strategy;
  const { width, height } = dimensions;
  const { align = 1, maxEdge, maxArea } = bounds;
  const scale = Math.min(
    1,
    maxEdge / Math.max(width, height),
    Math.sqrt(maxArea / (width * height)),
  );
  const result = explicitSize
    ? dimensions
    : {
        width: Math.floor((width * scale) / align) * align,
        height: Math.floor((height * scale) / align) * align,
      };
  validateBounds(
    result,
    bounds,
    strategy.errorMessage,
    explicitSize ? width / height : parseImageRatio(aspectRatio),
  );
  return result;
}

export function matchImageAspectRatio(
  aspect: string,
  ratios: readonly string[],
  label = "Gemini 模型",
): string {
  const numeric = parseImageRatio(aspect);
  const ratio = ratios.find(
    (value) => Math.abs(parseImageRatio(value) - numeric) < 0.000001,
  );
  if (!ratio) {
    const subject = label === "模型" ? "此模型" : `此 ${label}`;
    throw new Error(
      `${subject}不支持比例 ${aspect}，支持：${ratios.join("、")}。调整前请先向用户说明。`,
    );
  }
  return ratio;
}

export function calculateTableSize(
  strategy: Extract<
    ImageSizeStrategy,
    { kind: "exact-tier-table" | "scaled-ratio-table" }
  >,
  aspectRatio: string,
  resolution: string,
) {
  if (strategy.kind === "exact-tier-table") {
    const tier = strategy.tiers.indexOf(
      resolution === "auto" ? strategy.autoFallbackTier : resolution,
    );
    const size =
      (Object.hasOwn(strategy.table, aspectRatio)
        ? strategy.table[aspectRatio]?.[tier]
        : undefined) ?? "1024x1024";
    return parseExplicitImageSize(size);
  }
  const [width, height] = (Object.hasOwn(strategy.table, aspectRatio)
    ? strategy.table[aspectRatio]
    : undefined) ?? [1024, 1024];
  const factor = Object.hasOwn(strategy.factors, resolution)
    ? (strategy.factors[resolution] ?? strategy.defaultFactor)
    : strategy.defaultFactor;
  return { width: width * factor, height: height * factor };
}
