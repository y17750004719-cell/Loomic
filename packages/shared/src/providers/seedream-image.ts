import {
  IMAGE_RATIOS,
  type ImageCustomSizeBounds,
  type ImageGenerationOptions,
  type ImageModelCapabilities,
  type ImageOutputOptions,
  fitRegionSizeToBounds,
  parseImageRatio,
} from "../image-generation.js";

const SEEDREAM_5_5_MODEL_RE =
  /^(?:(?:doubao|dola)-)?seedream-(?:v5(?:\.5|-pro)|5[.-]5)(?:-(?:\d{6}|\d{8}|\d{4}-\d{2}-\d{2}))?$/;

export const SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS: ImageCustomSizeBounds = {
  maxEdge: 4096,
  minEdge: 240,
  minArea: 921_600,
  maxArea: 4_624_220,
  minRatio: 1 / 16,
  maxRatio: 16,
  align: 16,
};

const RESOLUTIONS = ["1k", "1.5k", "2k", "auto"] as const;
const TARGET_AREAS = {
  "1k": 1_048_576,
  "1.5k": 2_359_296,
  "2k": 4_194_304,
} as const;

function extractNativeModel(model: string): string {
  return model.trim().toLowerCase().split(/[/:]/).at(-1)?.trim() ?? "";
}

export function isSeedream55Model(model: string): boolean {
  return SEEDREAM_5_5_MODEL_RE.test(extractNativeModel(model));
}

export function isOfficialSeedream55Model(model: string): boolean {
  return /^(?:doubao|dola)-seedream-5[.-]5(?:-(?:\d{6}|\d{8}|\d{4}-\d{2}-\d{2}))?$/.test(
    extractNativeModel(model),
  );
}

export function getSeedreamImageCapabilities(
  model: string,
): ImageModelCapabilities | undefined {
  if (!isSeedream55Model(model)) return undefined;
  return {
    outputFormats: ["png", "jpg"],
    qualities: [],
    resolutions: [...RESOLUTIONS],
    defaultResolution: "2k",
    requestFields: ["size", "output_format", "background"],
    inputModes: ["text-to-image", "image-to-image"],
    maxInputImages: 10,
    maxOutputs: 1,
    ...(isOfficialSeedream55Model(model)
      ? { layerDecomposition: "parameter" }
      : {}),
    transparentBackground: true,
    backgrounds: ["auto", "opaque", "transparent"],
    supportsCustomSize: true,
    customSize: SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS,
  };
}

type SeedreamImageInput = ImageGenerationOptions &
  ImageOutputOptions & {
    model?: string | undefined;
    aspectRatioMode?: "provider" | undefined;
  };

function resolveSeedreamResolution(input: SeedreamImageInput): string {
  const resolution = input.resolution ?? "2k";
  if (!RESOLUTIONS.includes(resolution as (typeof RESOLUTIONS)[number]))
    throw new Error("Seedream 5.5 仅支持 1K、1.5K、2K 或自动清晰度。");
  return resolution;
}

function ratioForInput(input: SeedreamImageInput): {
  aspectRatio: string;
  ratio: number;
  ratioKey: keyof typeof IMAGE_RATIOS | "custom";
  customRatio?: string;
} {
  const aspectRatio = input.aspectRatio ?? "1:1";
  const ratio = parseImageRatio(aspectRatio);
  const ratioKey = (Object.entries(IMAGE_RATIOS).find(
    ([, value]) => value === aspectRatio,
  )?.[0] ?? "custom") as keyof typeof IMAGE_RATIOS | "custom";
  return {
    aspectRatio,
    ratio,
    ratioKey,
    ...(ratioKey === "custom" ? { customRatio: aspectRatio } : {}),
  };
}

function validateSeedreamSize(width: number, height: number): void {
  const bounds = SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS;
  const ratio = width / height;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width % (bounds.align ?? 1) !== 0 ||
    height % (bounds.align ?? 1) !== 0 ||
    width < (bounds.minEdge ?? 1) ||
    height < (bounds.minEdge ?? 1) ||
    width > bounds.maxEdge ||
    height > bounds.maxEdge ||
    width * height < (bounds.minArea ?? 0) ||
    width * height > bounds.maxArea ||
    ratio < (bounds.minRatio ?? 0) ||
    ratio > (bounds.maxRatio ?? Number.POSITIVE_INFINITY)
  )
    throw new Error(
      "Seedream 5.5 的尺寸需为 16 的倍数、比例在 1:16 至 16:1、边长为 240–4096px、总像素为 921,600–4,624,220。",
    );
}

function parseExplicitSize(size: string): { width: number; height: number } {
  const match = /^(\d+)x(\d+)$/.exec(size.trim().toLowerCase());
  if (!match) throw new Error("Seedream size 应为 auto 或 WIDTHxHEIGHT。");
  const width = Number(match[1]);
  const height = Number(match[2]);
  validateSeedreamSize(width, height);
  return { width, height };
}

export function resolveSeedreamImageOptions(input: SeedreamImageInput) {
  const resolution = resolveSeedreamResolution(input);
  const { aspectRatio, ratioKey, customRatio } = ratioForInput(input);
  const explicitSize = input.size && input.size !== "auto";
  if (explicitSize) parseExplicitSize(input.size as string);
  return {
    ratio: ratioKey,
    resolution,
    quality: undefined,
    aspectRatio,
    customRatio,
    ...(input.size ? { size: input.size } : {}),
  };
}

export function calculateSeedreamImageSize(input: SeedreamImageInput) {
  const options = resolveSeedreamImageOptions(input);
  const resolution = options.resolution;
  const providerMode = input.aspectRatioMode === "provider";
  if (providerMode) {
    if (resolution === "auto")
      return { width: 1024, height: 1024, size: "auto" };
    const edge =
      resolution === "1k" ? 1024 : resolution === "1.5k" ? 1536 : 2048;
    return { width: edge, height: edge, size: resolution.replace("k", "K") };
  }
  if (
    input.size === "auto" ||
    (!input.size && resolution === "auto" && !input.aspectRatio)
  )
    return { width: 1024, height: 1024, size: "auto" };
  if (input.size && input.size !== "auto") {
    const { width, height } = parseExplicitSize(input.size);
    return { width, height, size: `${width}x${height}` };
  }

  const effectiveResolution = resolution === "auto" ? "2k" : resolution;
  const targetArea =
    TARGET_AREAS[effectiveResolution as keyof typeof TARGET_AREAS];
  const ratio = parseImageRatio(options.aspectRatio);
  const idealWidth = Math.sqrt(targetArea * ratio);
  const idealHeight = Math.sqrt(targetArea / ratio);
  const fitted = fitRegionSizeToBounds(
    idealWidth,
    idealHeight,
    SEEDREAM_5_5_CUSTOM_SIZE_BOUNDS,
  );
  if (!fitted) throw new Error("Seedream 5.5 无法为当前宽高比计算合法尺寸。");
  validateSeedreamSize(fitted.width, fitted.height);
  return { ...fitted, size: `${fitted.width}x${fitted.height}` };
}
