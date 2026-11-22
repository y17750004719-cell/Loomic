import { createHash } from "node:crypto";
import sharp from "sharp";

type ImagePreview = {
  buffer: Buffer;
  mimeType: string;
  etag: string;
  originalLongEdge?: number;
};

export function createImagePreviews() {
  const limit = 32 * 1024 * 1024;
  const stored = new Map<string, ImagePreview>();
  const pending = new Map<string, Promise<ImagePreview>>();
  const active = new Set<Promise<ImagePreview>>();
  let bytes = 0;

  return async (
    asset: { buffer: Buffer; mimeType: string },
    size: 256 | 768 | 2048,
  ) => {
    const hash = createHash("sha256").update(asset.buffer).digest("hex");
    const original = { ...asset, etag: `"${hash}"` };
    if (
      !["image/png", "image/jpeg", "image/webp", "image/avif"].includes(
        asset.mimeType,
      )
    )
      return original;

    const key = `${asset.mimeType}:${hash}:${size}`;
    const cached = stored.get(key);
    if (cached) {
      stored.delete(key);
      stored.set(key, cached);
      return cached;
    }
    const existing = pending.get(key);
    if (existing) return existing;

    const generate = async () => {
      while (active.size >= 4) await Promise.race(active);
      const processing = (async () => {
        try {
          const source = sharp(asset.buffer, { limitInputPixels: 64_000_000 });
          const { pages, width, height } = await source.metadata();
          if (pages && pages > 1) return original;
          const buffer = await source
            .rotate()
            .resize(size, size, { fit: "inside", withoutEnlargement: true })
            .webp({ quality: 78 })
            .toBuffer();
          const preview = {
            buffer,
            mimeType: "image/webp",
            etag: `"${hash}-${size}"`,
            originalLongEdge: Math.max(width, height),
          };
          if (buffer.length <= limit) {
            for (const [oldKey, old] of stored) {
              if (bytes + buffer.length <= limit) break;
              stored.delete(oldKey);
              bytes -= old.buffer.length;
            }
            stored.set(key, preview);
            bytes += buffer.length;
          }
          return preview;
        } catch {
          return original;
        }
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
