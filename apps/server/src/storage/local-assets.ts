import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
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
