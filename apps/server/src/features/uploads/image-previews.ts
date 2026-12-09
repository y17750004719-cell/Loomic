import sharp from "sharp";

type ImagePreview = {
  buffer: Buffer;
  mimeType: string;
  etag: string;
  originalLongEdge?: number;
};

export function createImagePreviews() {
  const limit = 32 * 1024 * 1024;
  const stored = new Map<string, ImagePreview | null>();
  const pending = new Map<string, Promise<ImagePreview | null>>();
  const active = new Set<Promise<ImagePreview | null>>();
  let bytes = 0;

  return async (
    asset: { read: () => Promise<Buffer>; mimeType: string; version: string },
    size: 256 | 768 | 2048,
  ) => {
    if (
      !["image/png", "image/jpeg", "image/webp", "image/avif"].includes(
        asset.mimeType,
      )
    ) {
      return null;
    }

    const key = `${asset.mimeType}:${asset.version}:${size}`;
    const cached = stored.get(key);
    if (cached !== undefined) {
      stored.delete(key);
      stored.set(key, cached);
      return cached;
    }
    const existing = pending.get(key);
    if (existing) return existing;

    const generate = async () => {
      while (active.size >= 4)
        await Promise.race(active).catch(() => undefined);
      const processing = (async () => {
        const input = await asset.read();
        let preview: ImagePreview | null = null;
        try {
          const source = sharp(input, { limitInputPixels: 80_000_000 });
          const { pages, width, height } = await source.metadata();
          if (!pages || pages === 1) {
            preview = {
              buffer: await source
                .rotate()
                .resize(size, size, { fit: "inside", withoutEnlargement: true })
                .webp({ quality: 78 })
                .toBuffer(),
              mimeType: "image/webp",
              etag: `"${asset.version}-${size}"`,
              originalLongEdge: Math.max(width, height),
            };
          }
        } catch {
          // Preserve the original representation if Sharp cannot decode an image.
        }
        const added = preview?.buffer.length ?? 0;
        if (added <= limit) {
          for (const [oldKey, old] of stored) {
            if (bytes + added <= limit && stored.size < 512) break;
            stored.delete(oldKey);
            bytes -= old?.buffer.length ?? 0;
          }
          stored.set(key, preview);
          bytes += added;
        }
        return preview;
      })();
      active.add(processing);
      try {
        return await processing;
      } finally {
        active.delete(processing);
      }
    };
    const work = generate().finally(() => pending.delete(key));
    pending.set(key, work);
    return work;
  };
}
