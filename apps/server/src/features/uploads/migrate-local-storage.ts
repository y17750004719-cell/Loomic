import { readLocalAsset, writeLocalAsset } from "./upload-service.js";

type SourceStorage = {
  storage: {
    listBuckets(): Promise<{
      data: Array<{ id: string }> | null;
      error: unknown;
    }>;
    from(bucket: string): {
      list(
        prefix: string,
        options: {
          limit: number;
          offset: number;
          sortBy: { column: string; order: string };
        },
      ): Promise<{
        data: Array<{
          id: string | null;
          name: string;
          metadata?: { size?: number };
        }> | null;
        error: unknown;
      }>;
      download(path: string): Promise<{ data: Blob | null; error: unknown }>;
    };
  };
};

export async function migrateLocalStorage(client: SourceStorage, root: string) {
  const counts = { copied: 0, existing: 0 };
  const { data: buckets, error } = await client.storage.listBuckets();
  if (error) throw new Error("Failed to list source storage buckets.");

  async function copyFolder(bucket: string, prefix: string) {
    const storage = client.storage.from(bucket);
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await storage.list(prefix, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error || !data) throw new Error("Failed to list source objects.");
      for (const object of data) {
        const path = prefix ? `${prefix}/${object.name}` : object.name;
        if (!object.id) {
          await copyFolder(bucket, path);
          continue;
        }
        const { data: blob, error } = await storage.download(path);
        if (error || !blob)
          throw new Error("Failed to download source object.");
        const buffer = Buffer.from(await blob.arrayBuffer());
        const expectedSize = Number(object.metadata?.size);
        if (
          !buffer.length ||
          (Number.isFinite(expectedSize) && expectedSize !== buffer.length)
        ) {
          throw new Error("Source object has an invalid size.");
        }
        let existing: Buffer | null = null;
        try {
          existing = await readLocalAsset(root, bucket, path);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
        if (existing) {
          if (!existing.equals(buffer))
            throw new Error(
              "Local file conflicts with source; no files were overwritten.",
            );
          counts.existing++;
        } else {
          await writeLocalAsset(root, bucket, path, buffer);
          counts.copied++;
        }
      }
      if (data.length < 100) break;
    }
  }

  for (const bucket of buckets ?? []) await copyFolder(bucket.id, "");
  return counts;
}
