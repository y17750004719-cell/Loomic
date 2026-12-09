import type { ImageCustomSizeBounds } from "@loomic/addon-sdk/image-size";

export const IMAGE_RATIOS = {
  square: "1:1",
  portrait: "2:3",
  landscape: "3:2",
  portrait43: "3:4",
  landscape43: "4:3",
  story: "9:16",
  wide: "16:9",
  ultrawide: "21:9",
  ultratall: "9:21",
} as const;

export type ImageRatio = keyof typeof IMAGE_RATIOS | "custom";
export type ImageResolution = "1k" | "2k" | "4k" | "8k" | "auto";
export type ImageQuality = "auto" | "low" | "medium" | "high" | "xhigh" | "max";
export type ImageOutputFormat = "png" | "jpg" | "webp" | "gif" | "svg";
export type ImageBackground = "auto" | "opaque" | "transparent";
export type ImageComplexity = "low" | "medium" | "high";
export type ImageGenerationMode = "text-to-image" | "image-to-image";
export type ImageThinkingLevel = "minimal" | "medium" | "high";
export type ImageSvgReasoningEffort =
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export interface ImageSvgOptions {
  model?: string | undefined;
  reasoning?: { effort?: ImageSvgReasoningEffort | undefined } | undefined;
}

export interface ImageModelCapabilities {
  outputFormats: readonly ImageOutputFormat[];
  qualities: readonly string[];
  resolutions: readonly string[];
  defaultResolution?: string | undefined;
  /** Native request-body fields supported by this model on its selected protocol. */
  requestFields?: readonly string[] | undefined;
  /** Whether the model's wire protocol accepts an alpha edit mask. */
  supportsEditMask?: boolean | undefined;
  transparentBackground?: boolean | undefined;
  /** Provider-native aspect ratios accepted without converting to pixels. */
  aspectRatios?: readonly string[] | undefined;
  /** How this model requests provider-selected framing on its wire protocol. */
  providerAspectRatio?:
    | "size-auto"
    | "size-auto-with-resolution"
    | "aspect-ratio-auto"
    | "omit";
  layerDecomposition?: "parameter" | "dedicated-model" | undefined;
  inputModes: readonly ImageGenerationMode[];
  maxInputImages?: number | undefined;
  maxOutputs: number;
  thinkingLevels?: readonly ImageThinkingLevel[] | undefined;
  defaultThinkingLevel?: ImageThinkingLevel | undefined;
  supportsCustomSize?: boolean | undefined;
  customSize?: ImageCustomSizeBounds | undefined;
  supportsExactSize?: boolean | undefined;
  /** Explicit WxH values accepted by a fixed-size model. */
  exactSizes?: readonly string[] | undefined;
  backgrounds?: readonly ImageBackground[] | undefined;
  supportsOutputCompression?: boolean | undefined;
  moderationLevels?: readonly ("auto" | "low")[] | undefined;
  complexityLevels?: readonly ImageComplexity[] | undefined;
  inputFidelities?: readonly ("high" | "low")[] | undefined;
  svg?: {
    modes: readonly ImageGenerationMode[];
    model?: string | undefined;
    modelRequired?: boolean | undefined;
    reasoningEfforts: readonly ImageSvgReasoningEffort[];
  };
  gif?: {
    modes: readonly ImageGenerationMode[];
    frameCountRange: readonly [number, number];
    minFrameDurationMs: number;
    frameDurationStepMs?: number | undefined;
  };
}

export type { ImageCustomSizeBounds } from "@loomic/addon-sdk/image-size";

export type ImageOutputOptions = {
  outputFormat?: ImageOutputFormat | undefined;
  n?: number | undefined;
  background?: ImageBackground | undefined;
  outputCompression?: number | undefined;
  moderation?: "auto" | "low" | undefined;
  complexity?: ImageComplexity | undefined;
  frameCount?: number | undefined;
  frameDurationMs?: number | undefined;
  svg?: ImageSvgOptions | undefined;
};

export interface ImageGenerationOptions {
  resolution?: string | undefined;
  quality?: string | undefined;
  thinkingLevel?: ImageThinkingLevel | undefined;
  aspectRatio?: string | undefined;
  size?: string | undefined;
  inputFidelity?: "high" | "low" | undefined;
}

export const SIZE_MAP = {
  square: ["1024x1024", "2048x2048", "4096x4096", "8192x8192"],
  portrait: ["1024x1536", "1360x2048", "2352x3520", "6656x9984"],
  landscape: ["1536x1024", "2048x1360", "3520x2352", "9984x6656"],
  portrait43: ["1008x1344", "1536x2048", "2448x3264", "7008x9344"],
  landscape43: ["1344x1008", "2048x1536", "3264x2448", "9344x7008"],
  story: ["720x1280", "1152x2048", "2160x3840", "6120x10880"],
  wide: ["1280x720", "2048x1152", "3840x2160", "10880x6120"],
  ultrawide: ["1280x544", "2048x880", "3840x1648", "12244x5248"],
  ultratall: ["544x1280", "880x2048", "1648x3840", "5248x12244"],
} as const;

export const RES_LONG_SIDE = {
  "1k": 1536,
  "2k": 2048,
  "4k": 3840,
  "8k": 22528,
};
export const RES_PIXEL_LIMIT = {
  "1k": 1_572_864,
  "2k": 4_194_304,
  "4k": 8_294_400,
  "8k": 67_108_864,
};
export function parseImageRatio(value: string): number {
  if (!/^\d+(?:\.\d+)?(?::\d+(?:\.\d+)?)?$/.test(value.trim()))
    throw new Error("宽高比格式应为 16:9 或 1.78。");
  const [width, height = 1] = value.trim().split(":").map(Number);
  const ratio = (width ?? 0) / height;
  if (!Number.isFinite(ratio) || ratio <= 0)
    throw new Error("宽高比必须是有限正数。");
  return ratio;
}

export function resolveImageOptions(
  options: ImageGenerationOptions & Pick<ImageOutputOptions, "outputFormat">,
) {
  const sizePreset = options.size
    ? (Object.entries(SIZE_MAP).find(([, sizes]) =>
        (sizes as readonly string[]).includes(options.size as string),
      ) as [keyof typeof IMAGE_RATIOS, readonly string[]] | undefined)
    : undefined;
  const sizeResolution = sizePreset
    ? ["1k", "2k", "4k", "8k"][sizePreset[1].indexOf(options.size as string)]
    : undefined;
  const aspectRatio =
    options.aspectRatio ?? IMAGE_RATIOS[sizePreset?.[0] ?? "square"];
  const ratio =
    (Object.keys(IMAGE_RATIOS) as (keyof typeof IMAGE_RATIOS)[]).find(
      (key) =>
        parseImageRatio(IMAGE_RATIOS[key]) === parseImageRatio(aspectRatio),
    ) ?? "custom";
  const resolution =
    options.resolution ??
    sizeResolution ??
    (options.outputFormat === "gif" ? "auto" : "2k");
  const quality = options.quality ?? "high";
  if (!["1k", "2k", "4k", "8k", "auto"].includes(resolution))
    throw new Error("Unsupported image resolution.");
  if (!["auto", "low", "medium", "high"].includes(quality))
    throw new Error("Unsupported image quality.");
  return {
    ratio: ratio as ImageRatio,
    resolution: resolution as ImageResolution,
    quality: quality as ImageQuality,
    aspectRatio,
    customRatio: ratio === "custom" ? aspectRatio : undefined,
  };
}

export function calculateImageSize(
  ratio: ImageRatio,
  resolution: ImageResolution,
  customRatio?: string,
): { width: number; height: number } {
  if (resolution === "auto") {
    if (ratio === "custom") parseImageRatio(customRatio ?? "");
    return { width: 1024, height: 1024 };
  }
  if (ratio !== "custom") {
    const [width, height] =
      SIZE_MAP[ratio][
        resolution === "1k"
          ? 0
          : resolution === "2k"
            ? 1
            : resolution === "4k"
              ? 2
              : 3
      ].split("x");
    return { width: Number(width), height: Number(height) };
  }
  const value = parseImageRatio(customRatio ?? "");
  const height = Math.min(
    RES_LONG_SIDE[resolution] / Math.max(value, 1),
    Math.sqrt(RES_PIXEL_LIMIT[resolution] / value),
  );
  const width = height * value;
  if (Math.min(width, height) < 64)
    throw new Error(
      "此比例在当前分辨率下的短边小于 64px，请提高分辨率或缩小比例。",
    );
  // Align the short side first, then derive the long side to preserve narrow ratios.
  if (value >= 1) {
    const alignedHeight = Math.floor(height / 16) * 16;
    return {
      width: Math.floor((alignedHeight * value) / 16) * 16,
      height: alignedHeight,
    };
  }
  const alignedWidth = Math.floor(width / 16) * 16;
  return {
    width: alignedWidth,
    height: Math.floor(alignedWidth / value / 16) * 16,
  };
}

export function nearestImageAspectRatio(
  ratio: string,
  supported: readonly string[],
): string {
  const target = parseImageRatio(ratio);
  return supported.reduce(
    (best, candidate) =>
      Math.abs(Math.log(parseImageRatio(candidate) / target)) <
      Math.abs(Math.log(parseImageRatio(best) / target))
        ? candidate
        : best,
    supported[0] ?? "1:1",
  );
}

export { fitRegionSizeToBounds } from "@loomic/addon-sdk/image-size";

export function isLayerDecompositionOnlyModel(
  capabilities: ImageModelCapabilities | undefined,
): boolean {
  return (
    capabilities?.layerDecomposition === "dedicated-model" &&
    capabilities.inputModes.length === 0
  );
}
