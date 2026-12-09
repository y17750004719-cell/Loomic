import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  renameSync,
  statSync,
} from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import type { FileDatabase } from "../database/file-store.js";
import { isWithinRoot } from "../lib/path-within.js";

export class LocalAssetError extends Error {
  readonly statusCode: number;
  readonly code: "upload_failed" | "asset_not_found";

  constructor(
    code: "upload_failed" | "asset_not_found",
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function writeLocalAsset(
  root: string,
  bucket: string,
  objectPath: string,
  buffer: Buffer,
  upsert = false,
) {
  const target = localAssetPath(root, bucket, objectPath);
  await mkdir(resolve(target, ".."), { recursive: true });
  await writeFile(target, buffer, upsert ? {} : { flag: "wx" });
}

export async function writeClaimedAsset(
  database: FileDatabase,
  bucket: string,
  objectPath: string,
  source: Buffer | AsyncIterable<Uint8Array>,
  signal?: AbortSignal,
) {
  const target = localAssetPath(database.storageRoot, bucket, objectPath);
  await mkdir(database.storageRoot, { recursive: true });
  const staging = await mkdtemp(join(database.storageRoot, ".worker-asset-"));
  const staged = join(staging, "asset");
  try {
    if (Buffer.isBuffer(source))
      await writeFile(staged, source, { mode: 0o600 });
    else
      await pipeline(source, createWriteStream(staged, { mode: 0o600 }), {
        signal,
      });
    const size = (await stat(staged)).size;
    await mkdir(dirname(target), { recursive: true });
    const existing = await stat(target).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return undefined;
      },
    );
    const registeredAsset = () =>
      database.sqlite
        .prepare("SELECT 1 FROM asset_objects WHERE bucket=? AND object_path=?")
        .get(bucket, objectPath);
    const matches =
      existing?.size === size &&
      Boolean(registeredAsset()) &&
      (Buffer.isBuffer(source)
        ? source.equals(await readFile(target))
        : (await fileHash(staged, signal)) ===
          (await fileHash(target, signal)));
    await database.withWriteLock(() => {
      signal?.throwIfAborted();
      if (registeredAsset()) {
        const current = statSync(target);
        if (
          matches &&
          current.size === size &&
          current.ino === existing?.ino &&
          current.dev === existing.dev &&
          current.ctimeMs === existing.ctimeMs
        )
          return;
        throw new Error(
          "Generated asset path is already registered with different content.",
        );
      }
      // A recovered claimant can replace a file left by a worker that never published its asset row.
      renameSync(staged, target);
    });
    return size;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function fileHash(path: string, signal?: AbortSignal) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path, { signal }))
    hash.update(chunk);
  return hash.digest("hex");
}

export async function readLocalAsset(
  root: string,
  bucket: string,
  objectPath: string,
) {
  return readFile(localAssetPath(root, bucket, objectPath));
}

export async function removeLocalAsset(
  root: string,
  bucket: string,
  objectPath: string,
) {
  await unlinkLocalAsset(root, bucket, objectPath);
}

export async function listLocalAssetNames(
  root: string,
  bucket: string,
  folder: string,
): Promise<string[]> {
  try {
    return await readdir(localAssetPath(root, bucket, folder));
  } catch {
    return [];
  }
}

export async function unlinkLocalAsset(
  root: string,
  bucket: string,
  objectPath: string,
) {
  await unlink(localAssetPath(root, bucket, objectPath)).catch((error) => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  });
}

export function localAssetPath(
  root: string,
  bucket: string,
  objectPath: string,
) {
  const rootPath = resolve(root);
  const target = resolve(rootPath, bucket, objectPath);
  if (!isWithinRoot(rootPath, target)) {
    throw new LocalAssetError("upload_failed", "Invalid asset path.", 400);
  }
  return target;
}

export function localAssetUrl(baseUrl: string, assetId: string): string {
  return `${baseUrl}/api/uploads/${assetId}/file`;
}

export function localStorageObjectUrl(
  baseUrl: string,
  bucket: string,
  objectPath: string,
): string {
  const path = [bucket, ...objectPath.split("/")]
    .map(encodeURIComponent)
    .join("/");
  return `${baseUrl}/api/local-files/${path}`;
}
