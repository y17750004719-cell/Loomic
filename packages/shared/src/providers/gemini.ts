import {
  IMAGE_RATIOS,
  type ImageGenerationOptions,
  type ImageOutputOptions,
  type ImageThinkingLevel,
  parseImageRatio,
  resolveImageOptions,
} from "../image-generation.js";

export function isGeminiNanoBanana21(model: string) {
  return (
    model.split(":").at(-1)?.toLowerCase().includes("nano-banana-2.1") ?? false
  );
}

export function getGeminiImageCapabilities(model: string): {
  ratios: Record<string, string>;
  resolutions: string[];
  maxInputImages: number;
  supportsImageSize: boolean;
  defaultResolution?: string | undefined;
  thinkingLevels?: readonly ImageThinkingLevel[] | undefined;
  defaultThinkingLevel?: ImageThinkingLevel | undefined;
} {
  const native = model.split(":").at(-1)?.toLowerCase() ?? "";
  const flash25 = native.includes("2.5-flash-image");
  const flash31 = native.includes("3.1-flash-image");
  const nanoBanana21 = isGeminiNanoBanana21(model);
  const extendedRatios = flash31 || nanoBanana21;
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
  return {
    ratios,
    resolutions: nanoBanana21
      ? ["1k", "2k", "4k"]
      : flash25
        ? ["1k", "auto"]
        : flash31
          ? ["0.5k", "1k", "2k", "4k", "auto"]
          : ["1k", "2k", "4k", "auto"],
    maxInputImages: 14,
    supportsImageSize: !flash25,
    ...(flash31
      ? {
          thinkingLevels: ["minimal", "high"] as const,
          defaultThinkingLevel: "minimal" as const,
        }
      : nanoBanana21
        ? {
            defaultResolution: "1k",
            thinkingLevels: ["minimal", "medium", "high"] as const,
            defaultThinkingLevel: "medium" as const,
          }
        : {}),
  };
}

export function resolveGeminiImageOptions(
  input: ImageGenerationOptions &
    ImageOutputOptions & { model?: string | undefined },
) {
  const caps = getGeminiImageCapabilities(input.model ?? "");
  const resolution =
    input.resolution ??
    caps.defaultResolution ??
    (caps.resolutions.includes("2k") ? "2k" : "1k");
  const ratio = input.ratio ?? "square";
  const aspect =
    ratio === "custom"
      ? (input.customRatio ?? "")
      : (caps.ratios[ratio] ?? ratio);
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
    ...resolveImageOptions({
      ...input,
      ratio: "custom",
      customRatio: aspectRatio,
      resolution: resolution === "0.5k" ? "1k" : resolution,
    }),
    ratio,
    aspectRatio,
    resolution,
    customRatio: aspectRatio,
    ...(thinkingLevel ? { thinkingLevel } : {}),
  };
}

export function getGeminiThinkingConfig(
  model: string,
  supportsThinking?: boolean,
) {
  const native = model.toLowerCase().replace(/^models\//, "");
  if (supportsThinking === false) return undefined;
  if (/^gemini-(?:3|4)(?:[.-]|$)/.test(native))
    return { includeThoughts: true };
  if (/^gemini-2\.5-(?:pro|flash)(?:-|$)/.test(native))
    return { includeThoughts: true, thinkingBudget: -1 };
  return supportsThinking ? { includeThoughts: true } : undefined;
}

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
export function calculateGeminiImageSize(
  input: ImageGenerationOptions &
    ImageOutputOptions & { model?: string | undefined },
) {
  const options = resolveGeminiImageOptions(input);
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
          : 1;
  return { width: width * factor, height: height * factor };
}
