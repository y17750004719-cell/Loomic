type ReferenceOptions = {
  attachmentMap?: Record<string, string> | undefined;
  attachments?: ReadonlyArray<{ assetId: string; dataUri: string }> | undefined;
};

export function extractAssetIdFromReference(
  ref: string,
  options?: ReferenceOptions,
): string | undefined {
  if (ref.startsWith("asset:")) return ref.slice(6) || undefined;
  if (options?.attachmentMap && Object.hasOwn(options.attachmentMap, ref))
    return ref;
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref)
  )
    return ref;

  const localId =
    /^(?:https?:\/\/[^/]+)?\/api\/uploads\/([^/?#]+)\/file(?:[?#].*)?$/.exec(
      ref,
    )?.[1] ??
    /^(?:https?:\/\/[^/]+)?\/api\/assets\/([^/?#]+)(?:[?#].*)?$/.exec(ref)?.[1];
  if (localId) {
    try {
      return decodeURIComponent(localId);
    } catch {
      return undefined;
    }
  }
  const ossId = /^oss:\/\/([^/?#]+)$/.exec(ref)?.[1];
  if (ossId) return ossId;
  if (ref.startsWith("data:image/") && options?.attachments) {
    const matches = new Set(
      options.attachments
        .filter(({ dataUri }) => dataUri === ref)
        .map(({ assetId }) => assetId),
    );
    if (matches.size === 1) return matches.values().next().value;
  }
  return undefined;
}

export function extractReferenceAssetIds(
  refs: readonly string[] = [],
  options?: ReferenceOptions,
): string[] {
  const ids = new Set<string>();
  for (const ref of refs) {
    const id = extractAssetIdFromReference(ref, options);
    if (id) ids.add(id);
  }
  return [...ids];
}
