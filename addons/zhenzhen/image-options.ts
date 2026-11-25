import type {
  ImageGenerationOptions,
  ImageModelCapabilities,
  ImageOutputOptions,
} from "./image-types.js";

export interface ZhenzhenImageOptions {
  size?: string;
}

export const ZHENZHEN_IMAGE_RATIOS: Record<string, string> = {
  square: "1:1",
  portrait: "2:3",
  landscape: "3:2",
  portrait43: "3:4",
  landscape43: "4:3",
  story: "9:16",
  wide: "16:9",
  ultrawide: "21:9",
  ultratall: "9:21",
  landscape54: "5:4",
  portrait54: "4:5",
  panorama: "2:1",
  tall: "1:2",
  banner: "3:1",
  poster: "1:3",
};

export function isZhenzhenImageModel(model: unknown): model is string {
  return typeof model === "string" && model.startsWith("ZHENZHEN/z-image:");
}

type ZhenzhenImageInput = ImageGenerationOptions &
  ImageOutputOptions & { model?: string };

export function resolveZhenzhenImageOptions(input: ZhenzhenImageInput) {
  const options = input.providerOptions?.zhenzhen as
    | ZhenzhenImageOptions
    | undefined;
  const ratio = input.ratio ?? "square";
  const aspectRatio =
    options?.size && /^\d+x\d+$/.test(options.size)
      ? options.size.replace("x", ":")
      : options?.size === "auto"
        ? "1:1"
        : options?.size
          ? options.size
          : ratio === "custom"
            ? (input.customRatio ?? "")
            : (ZHENZHEN_IMAGE_RATIOS[ratio] ?? ratio);
  const resolution =
    input.resolution ??
    (input.outputFormat === "gif"
      ? "auto"
      : getZhenzhenImageCapabilities(input.model ?? "").resolutions.includes(
            "2k",
          )
        ? "2k"
        : "1k");
  const quality = input.quality ?? "high";
  if (!["0.5k", "1k", "2k", "4k", "auto"].includes(resolution))
    throw new Error("ZHENZHEN resolution must be 0.5k, 1k, 2k, 4k or auto.");
  if (!ZHENZHEN_IMAGE_QUALITIES.some(([key]) => key === quality))
    throw new Error("Unsupported ZHENZHEN image quality.");
  if (!/^\d+(?:\.\d+)?(?::\d+(?:\.\d+)?)?$/.test(aspectRatio))
    throw new Error("ZHENZHEN 宽高比格式应为 16:9 或 1.78。");
  const [w = 0, h = 1] = aspectRatio.split(":").map(Number);
  if (!Number.isFinite(w / h) || w <= 0 || h <= 0)
    throw new Error("ZHENZHEN 宽高比必须为有限正数。");
  return {
    ratio,
    aspectRatio,
    resolution,
    quality,
    ...(input.customRatio !== undefined
      ? { customRatio: input.customRatio }
      : {}),
  };
}

// Keep existing fixed-size requests stable while owning the vendor's size limits.
const ZHENZHEN_PIXEL_PRESETS: Record<string, [string, string, string]> = {
  square: ["1024x1024", "2048x2048", "2880x2880"],
  portrait: ["1024x1536", "1360x2048", "2352x3520"],
  landscape: ["1536x1024", "2048x1360", "3520x2352"],
  portrait43: ["1008x1344", "1536x2048", "2448x3264"],
  landscape43: ["1344x1008", "2048x1536", "3264x2448"],
  story: ["720x1280", "1152x2048", "2160x3840"],
  wide: ["1280x720", "2048x1152", "3840x2160"],
  ultrawide: ["1280x544", "2048x880", "3840x1648"],
  ultratall: ["544x1280", "880x2048", "1648x3840"],
};

export const ZHENZHEN_IMAGE_OUTPUT_FORMATS = [
  "png",
  "jpg",
  "webp",
  "gif",
  "svg",
] as const;

/** ZHENZHEN owns these preview sizes and API bounds, independently of generic presets. */
export function calculateZhenzhenImageSize(input: ZhenzhenImageInput) {
  const options = resolveZhenzhenImageOptions(input);
  const native = input.providerOptions?.zhenzhen as
    | ZhenzhenImageOptions
    | undefined;
  if (native?.size && /^\d+x\d+$/.test(native.size)) {
    const [width = 0, height = 0] = native.size.split("x").map(Number);
    if (
      Math.min(width, height) < 16 ||
      width % 16 ||
      height % 16 ||
      Math.max(width, height) > 3840 ||
      width * height > 8294400
    )
      throw new Error(
        "ZHENZHEN exact size must use multiples of 16, longest edge ≤3840px and area ≤8294400px.",
      );
    return { width, height };
  }
  if (options.resolution === "auto" || native?.size === "auto")
    return {
      width: input.outputFormat === "gif" ? 512 : 1024,
      height: input.outputFormat === "gif" ? 512 : 1024,
    };
  const preset = !native?.size
    ? ZHENZHEN_PIXEL_PRESETS[options.ratio]
    : undefined;
  if (preset && options.resolution !== "0.5k") {
    const [width = 0, height = 0] = preset[
      options.resolution === "1k" ? 0 : options.resolution === "2k" ? 1 : 2
    ]
      .split("x")
      .map(Number);
    return { width, height };
  }
  const [w = 1, h = 1] = options.aspectRatio.split(":").map(Number);
  const ratio = w / h;
  const longSide =
    options.resolution === "0.5k"
      ? 768
      : options.resolution === "1k"
        ? 1536
        : options.resolution === "2k"
          ? 2048
          : 3840;
  const area =
    options.resolution === "0.5k"
      ? 393216
      : options.resolution === "1k"
        ? 1572864
        : options.resolution === "2k"
          ? 4194304
          : 8294400;
  const height = Math.min(
    longSide / Math.max(ratio, 1),
    Math.sqrt(area / ratio),
  );
  return {
    width: Math.floor((height * ratio) / 16) * 16,
    height: Math.floor(height / 16) * 16,
  };
}

export const ZHENZHEN_IMAGE_QUALITIES = [
  ["auto", "自动"],
  ["low", "低"],
  ["medium", "中"],
  ["high", "高"],
  ["xhigh", "超高"],
  ["max", "最高"],
] as const;

export function getZhenzhenImageCapabilities(model: string) {
  const id = model.split(":").at(-1)?.trim().toLowerCase() ?? "";
  const is26 = /^zhenzhen-image-g-v2\.6-(flare|sunburst|lowprice)$/.test(id);
  const isOfficial = /^zhenzhen-image-g-v2\.[56]-(flare|sunburst)$/.test(id);
  const supportsOutputFormat = is26 || isOfficial;
  const supportsComplexity = is26 && isOfficial;
  const maxInputImages = /^zhenzhen-image-nb-/i.test(id)
    ? 14
    : id === "zhenzhen-image-g-v2.5-lowprice"
      ? 15
      : 16;
  const resolutions =
    id === "zhenzhen-image-nb-flash" || id === "zhenzhen-image-nb-2-lite"
      ? ["1k", "auto"]
      : id === "zhenzhen-image-nb-2"
        ? ["0.5k", "1k", "2k", "4k", "auto"]
        : ["1k", "2k", "4k", "auto"];
  const imageCapabilities: ImageModelCapabilities = {
    outputFormats: supportsOutputFormat
      ? ["png", "jpg", "webp", ...(is26 ? (["gif", "svg"] as const) : [])]
      : [],
    qualities: ["auto", "low", "medium", "high", "xhigh", "max"],
    resolutions,
    inputModes:
      maxInputImages > 1
        ? ["text-to-image", "image-to-image"]
        : ["text-to-image"],
    maxInputImages,
    maxOutputs: 1,
    ...(supportsOutputFormat ? { transparentBackground: true } : {}),
    ...(is26
      ? {
          requestFields: [
            "model",
            "prompt",
            "images",
            "size",
            "n",
            "resolution",
            "quality",
            "output_format",
            "svg",
            "frame_count",
            "frame_duration_ms",
            ...(supportsComplexity
              ? ["complexity", "mask_url", "markup_url"]
              : []),
          ],
          ...(supportsComplexity ? { regionEdit: "mask" as const } : {}),
        }
      : {}),
    ...(supportsComplexity
      ? { complexityLevels: ["low", "medium", "high"] as const }
      : {}),
    ...(is26
      ? {
          svg: {
            modes: ["text-to-image"] as const,
            model: "gpt-5.4-mini",
            modelRequired: true,
            reasoningEfforts: [
              "none",
              "minimal",
              "low",
              "medium",
              "high",
              "xhigh",
              "max",
            ] as const,
          },
          gif: {
            modes: ["text-to-image"] as const,
            frameCountRange: [2, 16] as const,
            minFrameDurationMs: 20,
            frameDurationStepMs: 10,
          },
        }
      : {}),
  };
  return {
    supportsOutputFormat,
    supportsGifAnimation: is26,
    supportsSvgOutput: is26,
    supportsComplexity,
    maxInputImages,
    resolutions,
    imageCapabilities,
  };
}

/** Migrate only this built-in connection; custom OpenAI connections keep their rules. */
export function normalizeLegacyZhenzhenImageOptions(
  value: unknown,
  snakeCase = false,
): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return value;
  const input = value as Record<string, unknown>;
  if (
    typeof input.model !== "string" ||
    !input.model.startsWith("ZHENZHEN/z-image:")
  )
    return value;
  const key = snakeCase ? "provider_options" : "providerOptions";
  const providers = input[key];
  if (
    typeof providers !== "object" ||
    providers === null ||
    Array.isArray(providers)
  )
    return value;
  const { openai, zhenzhen, ...other } = providers as Record<string, unknown>;
  if (openai === undefined) return value;
  if (typeof openai !== "object" || openai === null || Array.isArray(openai))
    return value;
  if (
    zhenzhen !== undefined &&
    (typeof zhenzhen !== "object" ||
      zhenzhen === null ||
      Array.isArray(zhenzhen))
  )
    return value;
  return {
    ...input,
    [key]: { ...other, zhenzhen: { ...openai, ...zhenzhen } },
  };
}
