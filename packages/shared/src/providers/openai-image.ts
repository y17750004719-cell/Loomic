export type OpenAIImageBackground = "auto" | "opaque" | "transparent";
export type OpenAIImageComplexity = "low" | "medium" | "high";

export interface OpenAIImageOptions {
  background?: OpenAIImageBackground | undefined;
  outputCompression?: number | undefined;
  complexity?: OpenAIImageComplexity | undefined;
  frameCount?: number | undefined;
  frameDurationMs?: number | undefined;
}

const COMPLEXITY_MODELS = new Set([
  "gpt-image-2.6-sunburst",
  "gpt-image-2.6-flare",
]);

export function getOpenAIImageCapabilities(model: string) {
  const nativeModel = model.split(":").at(-1)?.trim().toLowerCase() ?? "";
  // shortcut: Infer GIF support from names; use capability metadata if names become ambiguous.
  const supportsGifAnimation =
    nativeModel.includes("image") &&
    /(?:^|[^\d.])2\.6(?![\d.])/.test(nativeModel);
  return {
    supportsOutputFormat:
      nativeModel.startsWith("gpt-image-") || supportsGifAnimation,
    supportsGifAnimation,
    supportsComplexity: COMPLEXITY_MODELS.has(nativeModel),
  };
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
