import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileTypeFromBuffer } from "file-type";
import type { FileState, RecordData } from "../../database/file-store.js";
import { validateFileType } from "../../lib/file-validation.js";
import { sanitizeSvg } from "../../lib/svg-sanitizer.js";
import { localAssetUrl, readLocalAsset } from "../../storage/local-assets.js";
import { structuredLogger } from "../../utils/structured-logger.js";

const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/svg+xml": "svg",
};

/** Media stays on disk; only the provider boundary recreates data URLs. */
export async function externalizeMedia<T>(
  value: T,
  storageRoot: string,
  assets: RecordData[],
  workspaceId: string,
  baseUrl = "http://localhost:3001",
  repairLegacyMime = false,
): Promise<T> {
  if (typeof value === "string") {
    const match =
      /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(value);
    if (!match?.[1] || !match[2]) {
      if (value.includes("data:image/") && /^[\s]*[\[{]/.test(value)) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(value);
        } catch {
          return value;
        }
        return JSON.stringify(
          await externalizeMedia(
            parsed,
            storageRoot,
            assets,
            workspaceId,
            baseUrl,
            repairLegacyMime,
          ),
        ) as T;
      }
      return value;
    }
    if (!/^[a-zA-Z0-9_-]{1,256}$/.test(workspaceId))
      throw new Error("Invalid media workspace");
    let mime = match[1].toLowerCase();
    let bytes = Buffer.from(match[2], "base64");
    if (
      !bytes.length ||
      bytes.toString("base64") !== match[2].replace(/\s/g, "")
    )
      throw new Error("Invalid inline image encoding");
    if (repairLegacyMime) {
      const detected = await fileTypeFromBuffer(bytes);
      if (
        detected &&
        Object.hasOwn(MIME_EXT, detected.mime) &&
        detected.mime !== mime
      ) {
        structuredLogger.warn("legacy_image_mime_repaired", {
          declared: mime,
          detected: detected.mime,
        });
        mime = detected.mime;
      }
    }
    if (mime === "image/svg+xml") bytes = Buffer.from(sanitizeSvg(bytes));
    await validateFileType(bytes, mime);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    let asset = assets.find(
      (a) => a.sha256 === sha256 && a.workspace_id === workspaceId,
    );
    if (!asset) {
      const objectPath = `${workspaceId}/content/${sha256}.${MIME_EXT[mime] ?? "bin"}`;
      const path = join(storageRoot, "project-assets", objectPath);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      try {
        await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (!bytes.equals(await readFile(path)))
          throw new Error("Content hash file mismatch");
      }
      asset = {
        id: `media-${workspaceId}-${sha256}`,
        workspace_id: workspaceId,
        project_id: null,
        bucket: "project-assets",
        object_path: objectPath,
        mime_type: mime,
        byte_size: bytes.length,
        sha256,
        created_at: new Date().toISOString(),
        deleted_at: null,
        delete_scheduled_at: null,
        orphaned_at: null,
      };
      assets.push(asset);
    }
    asset.deleted_at = null;
    asset.delete_scheduled_at = null;
    return localAssetUrl(baseUrl, String(asset.id)) as T;
  }
  if (Array.isArray(value)) {
    const result = [];
    for (const item of value)
      result.push(
        await externalizeMedia(
          item,
          storageRoot,
          assets,
          workspaceId,
          baseUrl,
          repairLegacyMime,
        ),
      );
    return result as T;
  }
  if (
    value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = await externalizeMedia(
        item,
        storageRoot,
        assets,
        workspaceId,
        baseUrl,
        repairLegacyMime,
      );
      if (
        key === "dataURL" &&
        typeof item === "string" &&
        item.startsWith("data:image/") &&
        typeof result[key] === "string"
      ) {
        result[key] =
          `oss://${(result[key] as string).split("/uploads/")[1]?.split("/")[0]}`;
      }
    }
    if (result.type === "image" || result.type === "image_url") {
      const url =
        typeof result.url === "string"
          ? result.url
          : typeof result.image_url === "string"
            ? result.image_url
            : (result.image_url as { url?: string })?.url;
      const id = url?.match(/\/api\/uploads\/([^/]+)\/file$/)?.[1];
      if (id) result.assetId = id;
    }
    return result as T;
  }
  return value;
}

export function mediaWorkspace(state: FileState, row?: RecordData): string {
  return String(
    row?.workspace_id ??
      state.projects?.find((p) => p.id === row?.project_id)?.workspace_id ??
      state.workspaces?.[0]?.id ??
      state.projects?.[0]?.workspace_id ??
      state.asset_objects?.[0]?.workspace_id ??
      "local",
  );
}

export async function restoreJobMedia<T>(
  value: T,
  storageRoot: string,
  getAsset: (id: string) => RecordData | undefined,
): Promise<T> {
  if (typeof value === "string") {
    const match = /^(?:https?:\/\/[^/]+)?\/api\/uploads\/([^/]+)\/file$/.exec(
      value,
    );
    if (!match?.[1]) return value;
    const asset = getAsset(decodeURIComponent(match[1]));
    if (!asset) throw new Error("Job input asset is missing");
    // Paths originate in validated asset metadata, not in the job payload.
    const bytes = await readLocalAsset(
      storageRoot,
      String(asset.bucket),
      String(asset.object_path),
    );
    return `data:${asset.mime_type};base64,${bytes.toString("base64")}` as T;
  }
  if (Array.isArray(value))
    return (await Promise.all(
      value.map((v) => restoreJobMedia(v, storageRoot, getAsset)),
    )) as T;
  if (
    value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.fromEntries(
      await Promise.all(
        Object.entries(value).map(async ([key, item]) => [
          key,
          await restoreJobMedia(item, storageRoot, getAsset),
        ]),
      ),
    ) as T;
  }
  return value;
}
