import {
  type ImageGenerationOptions,
  type ImageOutputOptions,
  calculateImageSize,
  parseImageRatio,
  resolveImageOptions,
} from "../image-generation.js";

export type OpenAIImageBackground = "auto" | "opaque" | "transparent";
export type OpenAIImageComplexity = "low" | "medium" | "high";

export interface OpenAIImageOptions {
  background?: OpenAIImageBackground | undefined;
  outputCompression?: number | undefined;
  complexity?: OpenAIImageComplexity | undefined;
  frameCount?: number | undefined;
  frameDurationMs?: number | undefined;
  size?: string | undefined;
  moderation?: "auto" | "low" | undefined;
  inputFidelity?: "high" | "low" | undefined;
}

export function getOpenAIImageCapabilities(model: string) {
  const nativeModel = model.split(":").at(-1)?.trim().toLowerCase() ?? "";
  // shortcut: Infer GIF support from names; use capability metadata if names become ambiguous.
  const supportsGifAnimation =
    nativeModel.includes("image") &&
    /(?:^|[^\d.])2\.6(?![\d.])/.test(nativeModel);
  const gptImage = nativeModel.startsWith("gpt-image-") || supportsGifAnimation;
  const customSize =
    /^gpt-image-2(?:[.-]|$)/.test(nativeModel) || supportsGifAnimation;
  const extendedQuality =
    supportsGifAnimation ||
    /^gpt-image-2\.5-(?:sunburst|flare)(?:-|$)/.test(nativeModel);
  return {
    supportsOutputFormat:
      nativeModel.startsWith("gpt-image-") || supportsGifAnimation,
    supportsGifAnimation,
    supportsComplexity: /^gpt-image-2\.[56]-(?:sunburst|flare)(?:-|$)/.test(
      nativeModel,
    ),
    supportsCustomSize: customSize,
    qualities: extendedQuality
      ? ["auto", "low", "medium", "high", "xhigh", "max"]
      : ["auto", "low", "medium", "high"],
    resolutions:
      gptImage && !customSize ? ["1k", "auto"] : ["1k", "2k", "4k", "auto"],
    maxInputImages: gptImage ? 16 : 1,
    inputFidelities: /^gpt-image-1\.5(?:-|$)/.test(nativeModel)
      ? ["low", "high"]
      : /^gpt-image-1-mini(?:-|$)/.test(nativeModel)
        ? ["low"]
        : [],
  };
}

export function resolveOpenAIImageOptions(
  input: ImageGenerationOptions &
    ImageOutputOptions & { model?: string | undefined },
) {
  const caps = getOpenAIImageCapabilities(input.model ?? "");
  const quality = input.quality ?? "high";
  const nativeSize = (
    input.providerOptions?.openai as OpenAIImageOptions | undefined
  )?.size;
  if (!caps.qualities.includes(quality))
    throw new Error(`此模型不支持质量 ${quality}。`);
  const resolved = resolveImageOptions({
    ...input,
    quality: "high",
    resolution:
      (nativeSize ? "auto" : input.resolution) ??
      (input.outputFormat === "gif"
        ? "auto"
        : caps.resolutions.includes("2k")
          ? "2k"
          : "1k"),
  });
  if (!caps.resolutions.includes(resolved.resolution))
    throw new Error("此模型仅支持标准尺寸或 auto，请选择 1K 或自动尺寸。");
  return { ...resolved, quality };
}

/** The displayed dimensions and the wire size share the same model rules. */
export function calculateOpenAIImageSize(
  input: ImageGenerationOptions &
    ImageOutputOptions & { model?: string | undefined },
) {
  const options = resolveOpenAIImageOptions(input);
  const nativeSize = (
    input.providerOptions?.openai as OpenAIImageOptions | undefined
  )?.size;
  const caps = getOpenAIImageCapabilities(input.model ?? "");
  if (nativeSize === "auto" || (!nativeSize && options.resolution === "auto"))
    return { width: 1024, height: 1024, size: "auto" };
  let width: number;
  let height: number;
  if (nativeSize) {
    const match = /^(\d+)x(\d+)$/.exec(nativeSize);
    if (!match) throw new Error("OpenAI size 应为 auto 或 WIDTHxHEIGHT。");
    width = Number(match[1]);
    height = Number(match[2]);
  } else {
    ({ width, height } = calculateImageSize(
      options.ratio,
      options.resolution,
      options.customRatio,
    ));
    if (caps.supportsCustomSize && input.outputFormat !== "gif") {
      const scale = Math.min(
        1,
        3840 / Math.max(width, height),
        Math.sqrt(8_294_400 / (width * height)),
      );
      width = Math.floor((width * scale) / 16) * 16;
      height = Math.floor((height * scale) / 16) * 16;
    }
  }
  if (caps.supportsCustomSize && input.outputFormat !== "gif") {
    const ratio = nativeSize
      ? width / height
      : parseImageRatio(options.aspectRatio);
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width % 16 ||
      height % 16 ||
      Math.max(width, height) > 3840 ||
      ratio < 1 / 3 ||
      ratio > 3 ||
      width * height < 655_360 ||
      width * height > 8_294_400
    )
      throw new Error(
        "此模型的尺寸需为 16 的倍数、比例在 1:3 至 3:1、长边不超过 3840px、总像素为 655,360–8,294,400。请说明限制后由用户选择调整。",
      );
  } else if (
    caps.supportsOutputFormat &&
    !caps.supportsCustomSize &&
    !["1024x1024", "1536x1024", "1024x1536"].includes(`${width}x${height}`)
  )
    throw new Error("此模型仅支持 1024x1024、1536x1024、1024x1536 或 auto。");
  return { width, height, size: `${width}x${height}` };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Keep persisted canvas settings, API clients and queued jobs readable. */
export function normalizeLegacyOpenAIImageOptions(
  value: unknown,
  snakeCase = false,
): unknown {
  if (!isRecord(value)) return value;
  const { gifOptions, ...result } = value;
  const optionsKey = snakeCase ? "provider_options" : "providerOptions";
  const legacy: Record<string, unknown> = {};
  for (const [camel, snake] of [
    ["background", "background"],
    ["outputCompression", "output_compression"],
    ["complexity", "complexity"],
    ["frameCount", "frame_count"],
    ["frameDurationMs", "frame_duration_ms"],
  ] as const) {
    const key = snakeCase ? snake : camel;
    if (result[key] !== undefined) legacy[camel] = result[key];
    delete result[key];
  }
  if (isRecord(gifOptions)) Object.assign(legacy, gifOptions);
  else if (gifOptions !== undefined) result.gifOptions = gifOptions;
  if (Object.keys(legacy).length > 0) {
    const providerOptions = result[optionsKey];
    if (providerOptions !== undefined && !isRecord(providerOptions))
      return value;
    const openai = providerOptions?.openai;
    if (openai !== undefined && !isRecord(openai)) return value;
    result[optionsKey] = {
      ...providerOptions,
      openai: { ...legacy, ...openai },
    };
  }
  return result;
}
