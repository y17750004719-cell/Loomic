import { normalizeLegacyZhenzhenImageOptions } from "./image-options.js";
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Read shared settings from legacy provider namespaces without mutating them. */
export function normalizeLegacyZhenzhenFields(
  value: unknown,
  snakeCase = false,
): unknown {
  if (!isRecord(value)) return value;
  const result = { ...value };
  const optionsKey = snakeCase ? "provider_options" : "providerOptions";
  const providerOptions = result[optionsKey];
  if (providerOptions !== undefined && !isRecord(providerOptions)) return value;
  const nextProviders = { ...(providerOptions ?? {}) };
  const rootKeys = [
    ["n", "n"],
    ["background", "background"],
    [
      "outputCompression",
      snakeCase ? "output_compression" : "outputCompression",
    ],
    ["complexity", "complexity"],
    ["moderation", "moderation"],
    ["frameCount", snakeCase ? "frame_count" : "frameCount"],
    ["frameDurationMs", snakeCase ? "frame_duration_ms" : "frameDurationMs"],
    ["svg", "svg"],
  ] as const;
  const gifOptions = result.gifOptions;
  if (gifOptions !== undefined && !isRecord(gifOptions)) return value;
  for (const [namespace, options] of Object.entries(nextProviders)) {
    if (options !== undefined && !isRecord(options)) return value;
    if (!isRecord(options) || !["openai", "zhenzhen"].includes(namespace))
      continue;
    const migrated = { ...options };
    for (const [field, rootKey] of rootKeys) {
      const nestedValue =
        migrated[field] ?? (snakeCase ? migrated[rootKey] : undefined);
      if (result[rootKey] === undefined && nestedValue !== undefined)
        result[rootKey] = nestedValue;
      delete migrated[field];
      if (snakeCase) delete migrated[rootKey];
    }
    if (result.quality === undefined && migrated.quality !== undefined)
      result.quality = migrated.quality;
    // Remove the legacy key so strict request schemas do not receive it.
    // biome-ignore lint/performance/noDelete: the property must be absent.
    delete migrated.quality;
    if (Object.keys(migrated).length) nextProviders[namespace] = migrated;
    else delete nextProviders[namespace];
  }
  if (isRecord(gifOptions)) {
    const frameCountKey = snakeCase ? "frame_count" : "frameCount";
    const frameDurationKey = snakeCase
      ? "frame_duration_ms"
      : "frameDurationMs";
    const legacyGifOptions = Object.fromEntries(
      Object.entries(gifOptions).filter(
        ([key]) =>
          ![
            "frameCount",
            "frameDurationMs",
            ...(snakeCase ? ["frame_count", "frame_duration_ms"] : []),
          ].includes(key),
      ),
    );
    const frameCount =
      gifOptions.frameCount ?? (snakeCase ? gifOptions.frame_count : undefined);
    const frameDurationMs =
      gifOptions.frameDurationMs ??
      (snakeCase ? gifOptions.frame_duration_ms : undefined);
    if (result[frameCountKey] === undefined && frameCount !== undefined)
      result[frameCountKey] = frameCount;
    if (result[frameDurationKey] === undefined && frameDurationMs !== undefined)
      result[frameDurationKey] = frameDurationMs;
    // Keep malformed legacy fields visible to the strict schema instead of
    // silently dropping them during compatibility normalization.
    if (Object.keys(legacyGifOptions).length) return value;
  }
  // Remove the legacy key so strict request schemas do not receive it.
  // biome-ignore lint/performance/noDelete: the property must be absent.
  delete result.gifOptions;
  if (Object.keys(nextProviders).length) result[optionsKey] = nextProviders;
  else delete result[optionsKey];
  return result;
}

export function normalizeLegacyImageOutputOptions(value: unknown) {
  return normalizeLegacyZhenzhenImageOptions(
    normalizeLegacyZhenzhenFields(value),
  );
}
export function normalizeLegacyImageJobOptions(value: unknown) {
  return normalizeLegacyZhenzhenImageOptions(
    normalizeLegacyZhenzhenFields(value, true),
    true,
  );
}
