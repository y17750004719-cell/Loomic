export const CUSTOM_PROVIDER_ID_PATTERN = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/;
export const CUSTOM_PROVIDER_ID_MAX_LENGTH = 64;

const RESERVED_PROVIDER_IDS = new Set(
  [
    "deepseek",
    "google",
    "google-official",
    "google-vertex",
    "vertex",
    "replicate",
    "metaso",
    "volces",
    "builtin",
    "custom",
  ].map(normalizeProviderEnvKey),
);

export function normalizeProviderEnvKey(value: string) {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_");
}

export function validateCustomProviderId(
  value: string,
  additionalReservedIds: readonly string[] = [],
  allowLegacyConnectionId = false,
): string | null {
  const id = value.trim();
  if (
    id.length < 1 ||
    id.length > CUSTOM_PROVIDER_ID_MAX_LENGTH ||
    !CUSTOM_PROVIDER_ID_PATTERN.test(id)
  )
    return "Use 1-64 letters or numbers, separated by single hyphens or underscores.";

  const normalized = normalizeProviderEnvKey(id);
  if (
    RESERVED_PROVIDER_IDS.has(normalized) ||
    additionalReservedIds.some(
      (reserved) => normalizeProviderEnvKey(reserved) === normalized,
    )
  )
    return `Provider ID "${id}" is reserved.`;

  if (/^conn[-_]/i.test(id) && !allowLegacyConnectionId)
    return "Provider IDs cannot start with conn-.";

  return null;
}
