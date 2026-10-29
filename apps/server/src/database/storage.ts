import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  listLocalAssetNames,
  localStorageObjectUrl,
  readLocalAsset,
  removeLocalAsset,
  writeLocalAsset,
} from "../features/uploads/upload-service.js";

async function attempt<T>(operation: () => Promise<T>) {
  try {
    return { data: await operation(), error: null };
  } catch (error) {
    return {
      data: null,
      error: {
        message: error instanceof Error ? error.message : String(error),
        code: (error as NodeJS.ErrnoException).code ?? "local_storage_error",
      },
    };
  }
}

/** Local media keeps the same paths used by persisted oss:// references. */
export function createFileStorage(root: string, baseUrl: string) {
  return {
    listBuckets: () =>
      attempt(async () =>
        (await readdir(root, { withFileTypes: true }))
          .filter((entry) => entry.isDirectory())
          .map((entry) => ({ id: entry.name, name: entry.name })),
      ),
    from(bucket: string) {
      return {
        upload: (
          path: string,
          buffer: Buffer,
          options?: { contentType?: string; upsert?: boolean },
        ) =>
          attempt(async () => {
            await writeLocalAsset(root, bucket, path, buffer, options?.upsert);
            return { path };
          }),
        download: (path: string) =>
          attempt(
            async () =>
              new Blob([
                new Uint8Array(await readLocalAsset(root, bucket, path)),
              ]),
          ),
        remove: (paths: string[]) =>
          attempt(async () => {
            for (const path of paths)
              await removeLocalAsset(root, bucket, path);
            return paths.map((name) => ({ name }));
          }),
        createSignedUrl: (path: string, _expiresIn: number) =>
          attempt(async () => {
            await readLocalAsset(root, bucket, path);
            return { signedUrl: localStorageObjectUrl(baseUrl, bucket, path) };
          }),
        list: (
          prefix = "",
          options?: {
            limit?: number;
            offset?: number;
            sortBy?: { column: string; order: string };
          },
        ) =>
          attempt(async () => {
            const names = (
              await listLocalAssetNames(root, bucket, prefix)
            ).sort();
            if (options?.sortBy?.order === "desc") names.reverse();
            return Promise.all(
              names
                .slice(
                  options?.offset ?? 0,
                  (options?.offset ?? 0) + (options?.limit ?? 100),
                )
                .map(async (name) => {
                  const file = await stat(join(root, bucket, prefix, name));
                  return {
                    name,
                    id: file.isDirectory() ? null : `${prefix}/${name}`,
                    metadata: { size: file.size },
                  };
                }),
            );
          }),
      };
    },
  };
}
