import {
  IMAGE_RATIOS,
  type ImageGenerationOptions,
  type ImageOutputOptions,
  type ImageThinkingLevel,
  parseImageRatio,
} from "../image-generation.js";

export function isGeminiNanoBanana21(model: string) {
  return (
    model.split(":").at(-1)?.toLowerCase().includes("nano-banana-2.1") ?? false
  );
}

export function isGeminiNanoBanana3(model: string): boolean {
  const native = model.split(":").at(-1)?.trim().toLowerCase() ?? "";
  return /(?:^|\/)(?:gemini-)?nano[-_ ]banana[-_ ]3(?:$|-(?:preview|latest|\d{4}-\d{2}-\d{2}|\d{8})(?:[-_](?:1k|2k|4k|8k))?$|[-_](?:1k|2k|4k|8k)(?:-(?:preview|latest|\d{4}-\d{2}-\d{2}|\d{8}))?$)/.test(
    native,
  );
}

export function getGeminiImageCapabilities(model: string): {
  ratios: Record<string, string>;
  resolutions: string[];
  maxInputImages: number;
  supportsImageSize: boolean;
  supportsTransparentBackground?: true;
  supportsSvgLayering?: true;
  supportsNativeUpscale?: true;
  defaultResolution?: string | undefined;
  thinkingLevels?: readonly ImageThinkingLevel[] | undefined;
  defaultThinkingLevel?: ImageThinkingLevel | undefined;
} {
  const native = model.split(":").at(-1)?.toLowerCase() ?? "";
  const flash25 = native.includes("2.5-flash-image");
  const flash31 = native.includes("3.1-flash-image");
  const nanoBanana21 = isGeminiNanoBanana21(model);
  const nanoBanana3 = isGeminiNanoBanana3(model);
  const extendedRatios = flash31 || nanoBanana21 || nanoBanana3;
  const ratios = {
    ...Object.fromEntries(
      Object.entries(IMAGE_RATIOS).filter(([key]) => key !== "ultratall"),
    ),
    "4:5": "4:5",
    "5:4": "5:4",
    ...(extendedRatios
      ? { "1:4": "1:4", "4:1": "4:1", "1:8": "1:8", "8:1": "8:1" }
      : {}),
  } as Record<string, string>;
  if (nanoBanana3)
    return {
      ratios,
      resolutions: ["1k", "2k", "4k", "8k", "auto"],
      defaultResolution: "1k",
      maxInputImages: 14,
      supportsImageSize: true,
      supportsTransparentBackground: true,
      supportsSvgLayering: true,
      supportsNativeUpscale: true,
      thinkingLevels: ["minimal", "medium", "high"],
      defaultThinkingLevel: "medium",
    };
  return {
    ratios,
    resolutions: nanoBanana21
      ? ["1k", "2k", "4k", "auto"]
      : flash25
        ? ["1k", "auto"]
        : flash31
          ? ["0.5k", "1k", "2k", "4k", "auto"]
          : ["1k", "2k", "4k", "auto"],
    defaultResolution: flash25 || nanoBanana21 ? "1k" : "2k",
    maxInputImages: 14,
    supportsImageSize: !flash25,
    ...(flash31
      ? {
          thinkingLevels: ["minimal", "high"] as const,
          defaultThinkingLevel: "minimal" as const,
        }
      : nanoBanana21
        ? {
            thinkingLevels: ["minimal", "medium", "high"] as const,
            defaultThinkingLevel: "medium" as const,
          }
        : {}),
  };
}

export function resolveGeminiImageOptions(
  input: ImageGenerationOptions &
    ImageOutputOptions & {
      model?: string | undefined;
      task?: "upscale" | undefined;
    },
) {
  const caps = getGeminiImageCapabilities(input.model ?? "");
  if (input.quality !== undefined)
    throw new Error("Gemini images do not support quality.");
  if (
    input.outputFormat !== undefined &&
    input.outputFormat !== "png" &&
    !(input.outputFormat === "svg" && caps.supportsSvgLayering)
  )
    throw new Error(
      "This Gemini model does not support the requested output format.",
    );
  if (
    input.background !== undefined &&
    (!caps.supportsTransparentBackground ||
      !["auto", "opaque", "transparent"].includes(input.background))
  )
    throw new Error(
      "This Gemini model does not support the requested background.",
    );
  if (input.background === "transparent" && input.outputFormat === "svg")
    throw new Error("Transparent backgrounds require PNG or WebP output.");
  if (
    input.task !== undefined &&
    (input.task !== "upscale" || !caps.supportsNativeUpscale)
  )
    throw new Error("This Gemini model does not support the requested task.");
  if (input.task === "upscale" && input.outputFormat === "svg")
    throw new Error("Gemini native upscale requires raster output.");
  if (input.task === "upscale" && input.background !== undefined)
    throw new Error("Gemini native upscale does not support a background.");
  const resolution =
    input.resolution ??
    caps.defaultResolution ??
    (caps.resolutions.includes("2k") ? "2k" : "1k");
  const aspect = input.aspectRatio ?? "1:1";
  const numeric = parseImageRatio(aspect);
  const aspectRatio = Object.values(caps.ratios).find(
    (value) => Math.abs(parseImageRatio(value) - numeric) < 0.000001,
  );
  if (!aspectRatio)
    throw new Error(
      `此 Gemini 模型不支持比例 ${aspect}，支持：${Object.values(caps.ratios).join("、")}。调整前请先向用户说明。`,
    );
  if (!caps.resolutions.includes(resolution))
    throw new Error(
      `此 Gemini 模型支持的分辨率：${caps.resolutions.join("、")}。`,
    );
  const thinkingLevel = input.thinkingLevel ?? caps.defaultThinkingLevel;
  if (
    input.thinkingLevel &&
    !caps.thinkingLevels?.includes(input.thinkingLevel)
  )
    throw new Error(`此 Gemini 模型不支持思考等级 ${input.thinkingLevel}。`);
  return {
    aspectRatio,
    resolution,
    ...(thinkingLevel ? { thinkingLevel } : {}),
    ...(input.outputFormat !== undefined
      ? { outputFormat: input.outputFormat }
      : {}),
    ...(input.background !== undefined ? { background: input.background } : {}),
    ...(input.task !== undefined ? { task: input.task } : {}),
  };
}

export { getGeminiThinkingConfig } from "./thinking.js";

// Official generateContent output dimensions; the returned media remains authoritative.
const GEMINI_IMAGE_1K: Record<string, readonly [number, number]> = {
  "1:1": [1024, 1024],
  "1:4": [512, 2048],
  "1:8": [384, 3072],
  "2:3": [848, 1264],
  "3:2": [1264, 848],
  "3:4": [896, 1200],
  "4:1": [2048, 512],
  "4:3": [1200, 896],
  "4:5": [928, 1152],
  "5:4": [1152, 928],
  "8:1": [3072, 384],
  "9:16": [768, 1376],
  "16:9": [1376, 768],
  "21:9": [1584, 672],
};
const GEMINI_25_IMAGE: Record<string, readonly [number, number]> = {
  "1:1": [1024, 1024],
  "2:3": [832, 1248],
  "3:2": [1248, 832],
  "3:4": [864, 1184],
  "4:3": [1184, 864],
  "4:5": [896, 1152],
  "5:4": [1152, 896],
  "9:16": [768, 1344],
  "16:9": [1344, 768],
  "21:9": [1536, 672],
};
const GEMINI_NANO_BANANA_3_SIZES: Record<
  string,
  readonly [string, string, string, string]
> = {
  "1:1": ["1024x1024", "2048x2048", "4096x4096", "8192x8192"],
  "1:4": ["512x2048", "1024x4096", "2048x8192", "4096x16384"],
  "1:8": ["352x2816", "704x5632", "1408x11264", "2816x22528"],
  "2:3": ["832x1248", "1664x2496", "3328x4992", "6656x9984"],
  "3:2": ["1248x832", "2496x1664", "4992x3328", "9984x6656"],
  "3:4": ["864x1152", "1752x2336", "3504x4672", "7008x9344"],
  "4:1": ["2048x512", "4096x1024", "8192x2048", "16384x4096"],
  "4:3": ["1152x864", "2336x1752", "4672x3504", "9344x7008"],
  "4:5": ["895x1120", "1817x2272", "3634x4544", "7268x9088"],
  "5:4": ["1120x895", "2272x1817", "4544x3634", "9088x7268"],
  "8:1": ["2816x352", "5632x704", "11264x1408", "22528x2816"],
  "9:16": ["756x1344", "1530x2720", "3060x5440", "6120x10880"],
  "16:9": ["1344x756", "2720x1530", "5440x3060", "10880x6120"],
  "21:9": ["1493x640", "3061x1312", "6122x2624", "12244x5248"],
};

export function calculateGeminiImageSize(
  input: ImageGenerationOptions &
    ImageOutputOptions & { model?: string | undefined },
) {
  const options = resolveGeminiImageOptions(input);
  if (isGeminiNanoBanana3(input.model ?? "")) {
    const index = ["1k", "2k", "4k", "8k"].indexOf(options.resolution);
    const size =
      GEMINI_NANO_BANANA_3_SIZES[options.aspectRatio]?.[Math.max(0, index)] ??
      "1024x1024";
    const [width, height] = size.split("x");
    return { width: Number(width), height: Number(height) };
  }
  const table = input.model?.includes("2.5-flash-image")
    ? GEMINI_25_IMAGE
    : GEMINI_IMAGE_1K;
  const [width, height] = table[options.aspectRatio] ?? [1024, 1024];
  const factor =
    options.resolution === "0.5k"
      ? 0.5
      : options.resolution === "2k"
        ? 2
        : options.resolution === "4k"
          ? 4
          : options.resolution === "8k"
            ? 8
            : 1;
  return { width: width * factor, height: height * factor };
}
