import type {
  ImageGenerationMode,
  ImageGenerationOptions,
  ImageModelCapabilities,
  ImageOutputFormat,
  ImageOutputOptions,
} from "./image-generation.js";

type ImageSettings = ImageOutputOptions &
  Pick<ImageGenerationOptions, "inputFidelity" | "quality" | "size">;

export function getImageOutputFormats(
  caps: ImageModelCapabilities | undefined,
  mode: ImageGenerationMode,
): ImageOutputFormat[] {
  return (caps?.outputFormats ?? []).filter(
    (format) =>
      (format !== "gif" || caps?.gif?.modes.includes(mode)) &&
      (format !== "svg" || caps?.svg?.modes.includes(mode)),
  );
}

export function getDefaultImageQuality(caps: ImageModelCapabilities) {
  return (
    caps.defaultQuality ??
    (caps.qualities.includes("high") ? "high" : caps.qualities[0])
  );
}

export function supportsTransparentImageFormat(format?: ImageOutputFormat) {
  return format === undefined || format === "png" || format === "webp";
}

export function supportsImageOutputCompression(format?: ImageOutputFormat) {
  return format === "jpg" || format === "webp";
}

export function isSupportedImageRequestSize(
  caps: ImageModelCapabilities,
  size: string,
  format?: ImageOutputFormat,
): boolean {
  const match = /^([1-9]\d{1,4})x([1-9]\d{1,4})$/.exec(size);
  if (!match || (!caps.supportsExactSize && !caps.supportsCustomSize))
    return false;
  if (format === "gif" && caps.gif?.requiresAutoSize) return false;
  if (caps.exactSizes) return caps.exactSizes.includes(size);
  const bounds = caps.customSize;
  // GIF providers validate the dimensions of the assembled frame sheet.
  if (!bounds || format === "gif") return true;
  const width = Number(match[1]);
  const height = Number(match[2]);
  const alignment = bounds.align ?? 1;
  return (
    width % alignment === 0 &&
    height % alignment === 0 &&
    Math.min(width, height) >= (bounds.minEdge ?? 1) &&
    Math.max(width, height) <= bounds.maxEdge &&
    width * height >= (bounds.minArea ?? 0) &&
    width * height <= bounds.maxArea &&
    width / height >= (bounds.minRatio ?? 0) &&
    width / height <= (bounds.maxRatio ?? Number.POSITIVE_INFINITY)
  );
}

export function normalizeImageOutputOptions(
  caps: ImageModelCapabilities | undefined,
  input: ImageSettings,
  mode: ImageGenerationMode,
): ImageSettings {
  if (!caps) return {};
  const formats = getImageOutputFormats(caps, mode);
  const outputFormat =
    input.outputFormat === undefined
      ? undefined
      : formats.includes(input.outputFormat)
        ? input.outputFormat
        : formats[0];
  const effectiveFormat = outputFormat;
  const gif = effectiveFormat === "gif" ? caps.gif : undefined;
  const svgCaps = effectiveFormat === "svg" ? caps.svg : undefined;
  const svgModel =
    svgCaps?.allowCustomModel && !svgCaps.modelRequired
      ? input.svg?.model?.trim() || svgCaps.model
      : svgCaps?.model;
  const effort = input.svg?.reasoning?.effort;
  const svgEffort =
    effort && svgCaps?.reasoningEfforts.includes(effort) ? effort : undefined;
  const durationStep = gif?.frameDurationStepMs ?? 1;
  const options: ImageSettings = {
    outputFormat,
    quality:
      input.quality === undefined
        ? undefined
        : caps.qualities.includes(input.quality)
          ? input.quality
          : getDefaultImageQuality(caps),
    size:
      input.size &&
      isSupportedImageRequestSize(caps, input.size, effectiveFormat)
        ? input.size
        : undefined,
    inputFidelity:
      mode === "image-to-image" &&
      input.inputFidelity &&
      caps.inputFidelities?.includes(input.inputFidelity)
        ? input.inputFidelity
        : undefined,
    n:
      input.n !== undefined &&
      Number.isInteger(input.n) &&
      input.n >= 1 &&
      input.n <= (gif || svgCaps ? 1 : caps.maxOutputs)
        ? input.n
        : undefined,
    background:
      effectiveFormat !== "gif" &&
      input.background &&
      caps.backgrounds?.includes(input.background) &&
      (input.background !== "transparent" ||
        supportsTransparentImageFormat(effectiveFormat))
        ? input.background
        : undefined,
    outputCompression:
      caps.supportsOutputCompression &&
      supportsImageOutputCompression(effectiveFormat) &&
      input.outputCompression !== undefined &&
      Number.isFinite(input.outputCompression)
        ? Math.max(0, Math.min(100, Math.round(input.outputCompression)))
        : undefined,
    complexity:
      !gif?.excludeComplexity &&
      input.complexity &&
      caps.complexityLevels?.includes(input.complexity)
        ? input.complexity
        : undefined,
    moderation:
      input.moderation && caps.moderationLevels?.includes(input.moderation)
        ? input.moderation
        : undefined,
    frameCount:
      gif && input.frameCount !== undefined && Number.isFinite(input.frameCount)
        ? Math.max(
            gif.frameCountRange[0],
            Math.min(gif.frameCountRange[1], Math.round(input.frameCount)),
          )
        : undefined,
    frameDurationMs:
      gif &&
      input.frameDurationMs !== undefined &&
      Number.isFinite(input.frameDurationMs)
        ? Math.max(
            Math.ceil(gif.minFrameDurationMs / durationStep),
            Math.round(input.frameDurationMs / durationStep),
          ) * durationStep
        : undefined,
    svg:
      svgModel || svgEffort
        ? {
            ...(svgModel ? { model: svgModel } : {}),
            ...(svgEffort ? { reasoning: { effort: svgEffort } } : {}),
          }
        : undefined,
  };
  return Object.fromEntries(
    Object.entries(options).filter(([, value]) => value !== undefined),
  );
}

export function formatImageOutputSummary(
  caps: ImageModelCapabilities | undefined,
  value: ImageSettings,
  quality?: string,
): string | undefined {
  const format = value.outputFormat ?? caps?.outputFormats[0];
  if (format === "gif" && caps?.gif) {
    const {
      defaultFrameCount,
      frameCountRange,
      defaultFrameDurationMs,
      minFrameDurationMs,
    } = caps.gif;
    return `GIF · ${value.frameCount ?? defaultFrameCount ?? frameCountRange[0]} 帧 · ${value.frameDurationMs ?? defaultFrameDurationMs ?? minFrameDurationMs}ms`;
  }
  if (format === "svg" && caps?.svg) {
    const model = value.svg?.model ?? caps.svg.model;
    return model ? `SVG · ${model}` : "SVG";
  }
  if (value.size) return `${format?.toUpperCase() ?? "图片"} · ${value.size}`;
  if (value.outputFormat) {
    const selectedQuality = value.quality ?? quality;
    const qualityLabels: Record<string, string> = {
      auto: "自动",
      low: "低",
      medium: "中",
      high: "高",
      xhigh: "超高",
      max: "最高",
    };
    return [
      selectedQuality && caps?.qualities.includes(selectedQuality)
        ? (qualityLabels[selectedQuality] ?? selectedQuality)
        : undefined,
      value.outputFormat.toUpperCase(),
    ]
      .filter(Boolean)
      .join(" · ");
  }
}
