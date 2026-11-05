import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { constants, existsSync } from "node:fs";
import { copyFile, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { type ServerEnv, loadServerEnv } from "../src/config/env.js";
import { FileDatabase, tableRows } from "../src/database/legacy-file-store.js";
import {
  readLocalAsset,
  removeLocalAsset,
  writeLocalAsset,
} from "../src/features/uploads/upload-service.js";
import { validateFileType } from "../src/lib/file-validation.js";
import { sanitizeFileId } from "../src/lib/path-utils.js";

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/avif": "avif",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export async function extractCanvasImages(
  options: Pick<ServerEnv, "dataRoot" | "localStorageRoot">,
) {
  if (existsSync(join(options.dataRoot, "loomic.db")))
    throw new Error(
      "Legacy canvas extraction is retired after SQLite migration; use pnpm migrate:sqlite for JSON data",
    );
  const canvasesPath = join(options.dataRoot, "canvases.json");
  const result = await new FileDatabase(options.dataRoot).transaction(
    async (state) => {
      const createdObjects: string[] = [];
      try {
        const originalBytes = (await stat(canvasesPath)).size;
        let extracted = 0;
        let imageBytes = 0;
        const projects = tableRows(state, "projects");
        for (const canvas of tableRows(state, "canvases")) {
          assert(typeof canvas.id === "string", "Canvas ID is missing");
          const content = canvas.content;
          assert(
            content === undefined || isRecord(content),
            "Invalid canvas content",
          );
          let changed = false;
          // Recovery metadata can override content.files when the canvas loads.
          for (const files of [content?.files, canvas.recovered_files]) {
            if (files === undefined || files === null) continue;
            assert(isRecord(files), `Invalid files map in canvas ${canvas.id}`);
            for (const [fileId, file] of Object.entries(files)) {
              assert(isRecord(file), `Invalid file ${fileId}`);
              if (
                typeof file.dataURL !== "string" ||
                !file.dataURL.startsWith("data:image")
              )
                continue;

              const match = file.dataURL.match(
                /^data:(image\/[^;,]+);base64,([\s\S]+)$/,
              );
              assert(match, `Invalid image data URL: ${fileId}`);
              const [, mimeType, encoded] = match;
              assert(mimeType && encoded, `Missing image data: ${fileId}`);
              const extension = IMAGE_EXTENSIONS[mimeType];
              assert(extension, `Unsupported image type: ${mimeType}`);
              const buffer = Buffer.from(encoded, "base64");
              assert(
                buffer.length && buffer.toString("base64") === encoded,
                `Invalid base64: ${fileId}`,
              );
              // Legacy images can exceed today's upload limit; preserve their original bytes.
              await validateFileType(buffer, mimeType);

              const project = projects.find(
                (project) => project.id === canvas.project_id,
              );
              assert(
                typeof project?.workspace_id === "string",
                `Workspace not found for canvas ${canvas.id}`,
              );
              const hash = createHash("sha256").update(buffer).digest("hex");
              const objectPath = `${sanitizeFileId(project.workspace_id)}/canvas-files/${sanitizeFileId(canvas.id)}/${sanitizeFileId(fileId)}-${hash}.${extension}`;
              try {
                await writeLocalAsset(
                  options.localStorageRoot,
                  "project-assets",
                  objectPath,
                  buffer,
                );
                createdObjects.push(objectPath);
              } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "EEXIST")
                  throw error;
              }
              assert(
                buffer.equals(
                  await readLocalAsset(
                    options.localStorageRoot,
                    "project-assets",
                    objectPath,
                  ),
                ),
                `Stored image differs from source: ${fileId}`,
              );
              file.dataURL = `oss://project-assets/${objectPath}`;
              extracted++;
              imageBytes += buffer.length;
              changed = true;
            }
          }
          if (changed) {
            canvas.version =
              typeof canvas.version === "number" ? canvas.version + 1 : 2;
            canvas.updated_at = new Date().toISOString();
          }
        }
        let backupPath: string | undefined;
        if (extracted > 0) {
          backupPath = join(
            options.dataRoot,
            `canvases.backup-${Date.now()}.json`,
          );
          // The database lock also protects the exact pre-migration backup.
          await copyFile(canvasesPath, backupPath, constants.COPYFILE_EXCL);
          assert(
            (await readFile(canvasesPath)).equals(await readFile(backupPath)),
            "Backup verification failed",
          );
        }
        return { extracted, imageBytes, originalBytes, backupPath };
      } catch (error) {
        await Promise.all(
          createdObjects.map((objectPath) =>
            removeLocalAsset(
              options.localStorageRoot,
              "project-assets",
              objectPath,
            ),
          ),
        );
        throw error;
      }
    },
    ["canvases", "projects"],
  );
  return { ...result, newBytes: (await stat(canvasesPath)).size };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const result = await extractCanvasImages(loadServerEnv());
    console.log(JSON.stringify({ status: "complete", ...result }, null, 2));
  } catch (error) {
    console.error("Canvas image extraction failed:", error);
    process.exitCode = 1;
  }
}
