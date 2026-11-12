import type { CanvasDetail, Json } from "@loomic/shared";
import type { FastifyBaseLogger } from "fastify";

import type { AuthenticatedUser, LocalClient } from "../../database/user.js";
import {
  validateFileSize,
  validateFileType,
} from "../../lib/file-validation.js";
import { buildSafeStoragePath } from "../../lib/path-utils.js";
import { structuredLogger } from "../../utils/structured-logger.js";
import {
  listLocalAssetNames,
  localStorageObjectUrl,
  removeLocalAsset,
  writeLocalAsset,
} from "../uploads/upload-service.js";
import { parseCanvasContent, validateCanvasContent } from "./type-guards.js";
import type { CanvasContent, CanvasFile, CanvasFileRecord } from "./types.js";

export class CanvasServiceError extends Error {
  readonly statusCode: number;
  readonly code:
    | "canvas_not_found"
    | "canvas_load_failed"
    | "canvas_save_failed"
    | "canvas_type_mismatch"
    | "invalid_content"
    | "canvas_version_conflict";

  constructor(
    code:
      | "canvas_not_found"
      | "canvas_load_failed"
      | "canvas_save_failed"
      | "canvas_type_mismatch"
      | "invalid_content"
      | "canvas_version_conflict",
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type CanvasService = {
  getCanvas(user: AuthenticatedUser, canvasId: string): Promise<CanvasDetail>;
  saveCanvasContent(
    user: AuthenticatedUser,
    canvasId: string,
    content: unknown,
    expectedVersion?: number,
  ): Promise<{ version: number }>;
};

/**
 * Marker prefix for files that have been extracted to local storage.
 * Format: `oss://bucket/objectPath`
 */
const OSS_MARKER_PREFIX = "oss://";
const CANVAS_FILES_BUCKET = "project-assets";

/**
 * In-memory cache for canvas file recovery to reduce repeated database queries.
 * Key: `${canvasId}:${version}`, Value: recovered files + timestamp
 */
const recoveryCache = new Map<
  string,
  {
    files: CanvasFileRecord;
    timestamp: number;
  }
>();
const RECOVERY_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

export function createCanvasService(options: {
  createUserClient: (accessToken: string) => LocalClient;
  localStorageRoot?: string;
  localBaseUrl?: string;
  logger?: Pick<FastifyBaseLogger, "error">;
}): CanvasService {
  return {
    async getCanvas(user, canvasId) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("canvases")
        .select(
          "id, name, project_id, content, version, canvas_type, files_recovered, recovered_files",
        )
        .eq("id", canvasId)
        .single();

      if (error || !data) {
        throw new CanvasServiceError(
          "canvas_not_found",
          "Canvas not found.",
          404,
        );
      }

      if (data.canvas_type === "workflow") {
        throw new CanvasServiceError(
          "canvas_type_mismatch",
          "This is a workflow canvas. Open it from the workflow canvas page.",
          409,
        );
      }

      const parsedContent = parseCanvasContent(data.content ?? {});
      const recoveredFiles: Record<string, Record<string, unknown>> = {};
      if (isRecord(data.recovered_files)) {
        for (const [fileId, file] of Object.entries(data.recovered_files)) {
          if (validateRecoveredFile(file)) recoveredFiles[fileId] = file;
        }
      }
      const content: CanvasContent = {
        ...parsedContent,
        files: { ...parsedContent.files, ...recoveredFiles },
      };

      const { data: project, error: projectError } = await client
        .from("projects")
        .select("workspace_id")
        .eq("id", data.project_id)
        .single();

      // Resolve OSS-stored files back to base64 dataURLs for the frontend
      const resolvedContent = await resolveFilesFromStorage(
        client,
        content,
        projectError || !project
          ? undefined
          : {
              workspaceId: project.workspace_id,
              canvasId,
              version: data.version ?? 1,
              filesRecovered: data.files_recovered ?? false,
              recoveredFiles,
            },
        {
          ...(options.localStorageRoot
            ? { localStorageRoot: options.localStorageRoot }
            : {}),
          ...(options.localBaseUrl
            ? { localBaseUrl: options.localBaseUrl }
            : {}),
        },
      );

      return {
        id: data.id,
        name: data.name,
        projectId: data.project_id,
        version: data.version ?? 1,
        content: resolvedContent,
      };
    },

    async saveCanvasContent(user, canvasId, content, expectedVersion) {
      // Validate content structure
      let validatedContent: CanvasContent;
      try {
        validateCanvasContent(content);
        validatedContent = parseCanvasContent(content);
      } catch (error) {
        throw new CanvasServiceError(
          "invalid_content",
          `Invalid canvas content: ${error instanceof Error ? error.message : "Invalid content"}`,
          400,
        );
      }

      const client = options.createUserClient(user.accessToken);
      const uploadedFiles: string[] = []; // Track uploaded files for rollback

      try {
        const { data: canvas, error: canvasError } = await client
          .from("canvases")
          .select("project_id, version, canvas_type")
          .eq("id", canvasId)
          .single();
        if (canvasError || !canvas) {
          throw new CanvasServiceError(
            "canvas_not_found",
            "Canvas not found.",
            404,
          );
        }

        if (canvas.canvas_type === "workflow") {
          throw new CanvasServiceError(
            "canvas_type_mismatch",
            "Workflow canvas content cannot be saved as Excalidraw data.",
            409,
          );
        }

        const currentVersion = canvas.version ?? 1;

        // Verify version if provided (optimistic locking)
        if (
          expectedVersion !== undefined &&
          currentVersion !== expectedVersion
        ) {
          throw new CanvasServiceError(
            "canvas_version_conflict",
            `Canvas has been modified by another user. Expected version ${expectedVersion}, but current is ${currentVersion}.`,
            409,
          );
        }

        const { data: project, error: projectError } = await client
          .from("projects")
          .select("workspace_id")
          .eq("id", canvas.project_id)
          .single();
        if (projectError || !project) {
          return failCanvasSave(
            canvasId,
            "workspace_lookup",
            projectError,
            options.logger,
          );
        }

        // Extract base64 files to Storage, replacing dataURLs with oss:// markers
        const leanContent = await extractFilesToStorage(
          client,
          project.workspace_id,
          canvasId,
          validatedContent,
          uploadedFiles,
          options.logger,
          options.localStorageRoot,
        );

        // Update with version increment
        const newVersion = currentVersion + 1;
        const { data, error } = await client
          .from("canvases")
          .update({
            content: JSON.parse(JSON.stringify(leanContent)) as Json,
            version: newVersion,
            updated_at: new Date().toISOString(),
          })
          .eq("id", canvasId)
          .eq("version", currentVersion) // Optimistic lock check
          .select("version")
          .single();

        if (error) {
          if (error.code === "PGRST116") {
            throw new CanvasServiceError(
              "canvas_version_conflict",
              "Canvas was modified by another user during save",
              409,
            );
          }
          return failCanvasSave(
            canvasId,
            "canvas_update",
            error,
            options.logger,
          );
        }

        // If no data returned, version conflict occurred
        if (!data) {
          throw new CanvasServiceError(
            "canvas_version_conflict",
            "Canvas was modified by another user during save",
            409,
          );
        }

        return { version: newVersion };
      } catch (error) {
        // Rollback uploaded files on any error
        if (uploadedFiles.length > 0) {
          options.logger?.error(
            { canvasId, fileCount: uploadedFiles.length },
            "Rolling back uploaded files due to error",
          );

          try {
            if (options.localStorageRoot) {
              await Promise.all(
                uploadedFiles.map((path) =>
                  removeLocalAsset(
                    options.localStorageRoot as string,
                    CANVAS_FILES_BUCKET,
                    path,
                  ),
                ),
              );
            } else {
              const { error: cleanupError } = await client.storage
                .from(CANVAS_FILES_BUCKET)
                .remove(uploadedFiles);
              if (cleanupError) throw cleanupError;
            }
          } catch (cleanupError) {
            options.logger?.error(
              { canvasId, cleanupError },
              "Failed to cleanup files during rollback",
            );
          }
        }
        throw error;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// File extraction (save path): base64 dataURL → asset storage + oss:// marker
// ---------------------------------------------------------------------------

async function extractFilesToStorage(
  client: LocalClient,
  workspaceId: string,
  canvasId: string,
  content: CanvasContent,
  uploadedFiles: string[],
  logger?: Pick<FastifyBaseLogger, "error">,
  localStorageRoot?: string,
): Promise<CanvasContent> {
  const files = content.files;
  if (
    !files &&
    !content.elements?.some((element) => {
      const candidate = element;
      return candidate.type === "image" && typeof candidate.fileId === "string";
    })
  ) {
    return content;
  }

  const updatedFiles: CanvasFileRecord = {};

  await Promise.all(
    Object.entries(files).map(async ([fileId, fileData]) => {
      const dataURL =
        typeof fileData.dataURL === "string" ? fileData.dataURL : undefined;

      // Already extracted to storage — keep marker
      if (dataURL?.startsWith(OSS_MARKER_PREFIX)) {
        updatedFiles[fileId] = fileData;
        return;
      }

      // Only process base64 data URLs
      if (!dataURL?.startsWith("data:")) {
        updatedFiles[fileId] = fileData;
        return;
      }

      let parsed: ReturnType<typeof parseDataURL>;
      try {
        parsed = parseDataURL(dataURL);
      } catch {
        // Preserve the existing behavior for unparseable file data.
        updatedFiles[fileId] = fileData;
        return;
      }
      const { buffer, mimeType } = parsed;

      // Validate file size
      try {
        validateFileSize(buffer.length);
      } catch (error) {
        logger?.error(
          {
            fileId,
            size: buffer.length,
            error: error instanceof Error ? error.message : "Invalid file",
          },
          "File size validation failed",
        );
        updatedFiles[fileId] = fileData;
        return;
      }

      // Validate file type
      try {
        await validateFileType(buffer, mimeType);
      } catch (error) {
        logger?.error(
          {
            fileId,
            mimeType,
            error: error instanceof Error ? error.message : "Invalid file",
          },
          "File type validation failed",
        );
        updatedFiles[fileId] = fileData;
        return;
      }

      const ext = mimeToExt(mimeType);

      // Build safe storage path
      const objectPath = buildSafeStoragePath(
        workspaceId,
        canvasId,
        fileId,
        ext,
      );

      // Upsert: the same file ID may be re-saved
      if (localStorageRoot) {
        await writeLocalAsset(
          localStorageRoot,
          CANVAS_FILES_BUCKET,
          objectPath,
          buffer,
          true,
        );
      } else {
        const { error: uploadError } = await client.storage
          .from(CANVAS_FILES_BUCKET)
          .upload(objectPath, buffer, { contentType: mimeType, upsert: true });

        if (uploadError) {
          failCanvasSave(canvasId, "file_upload", uploadError, logger);
        }
      }

      // Track uploaded file for potential rollback
      uploadedFiles.push(objectPath);

      updatedFiles[fileId] = {
        ...fileData,
        dataURL: `${OSS_MARKER_PREFIX}${CANVAS_FILES_BUCKET}/${objectPath}`,
      };
    }),
  );

  return {
    ...content,
    files: updatedFiles,
  };
}

// ---------------------------------------------------------------------------
// File resolution (load path): oss:// marker → base64 dataURL
// ---------------------------------------------------------------------------

async function resolveFilesFromStorage(
  client: LocalClient,
  content: CanvasContent,
  canvas?: {
    workspaceId: string;
    canvasId: string;
    version: number;
    filesRecovered: boolean;
    recoveredFiles: Record<string, CanvasFile>;
  },
  options: { localStorageRoot?: string; localBaseUrl?: string } = {},
): Promise<CanvasContent> {
  const files = content.files;
  if (
    !files &&
    !content.elements?.some((element) => {
      const candidate = element;
      return candidate.type === "image" && typeof candidate.fileId === "string";
    })
  ) {
    return content;
  }

  // Separate OSS files from inline files
  const updatedFiles: CanvasFileRecord = {};
  const ossEntries: Array<{
    fileId: string;
    fileData: Record<string, unknown>;
    bucket: string;
    objectPath: string;
  }> = [];

  for (const [fileId, fileData] of Object.entries(files ?? {})) {
    const dataURL =
      typeof fileData.dataURL === "string" ? fileData.dataURL : undefined;
    if (!dataURL?.startsWith(OSS_MARKER_PREFIX)) {
      updatedFiles[fileId] = fileData;
      continue;
    }

    const ref = dataURL.slice(OSS_MARKER_PREFIX.length);
    const slashIdx = ref.indexOf("/");
    if (slashIdx === -1) {
      const { data: asset } = await client
        .from("asset_objects")
        .select("bucket, object_path")
        .eq("id", ref)
        .maybeSingle();
      if (asset?.bucket && asset.object_path) {
        ossEntries.push({
          fileId,
          fileData,
          bucket: asset.bucket,
          objectPath: asset.object_path,
        });
      }
      continue;
    }
    ossEntries.push({
      fileId,
      fileData,
      bucket: ref.slice(0, slashIdx),
      objectPath: ref.slice(slashIdx + 1),
    });
  }

  // Resolve private objects with short-lived signed URLs. The canvas editor
  // fetches these URLs and converts them into Excalidraw file data in memory.
  if (ossEntries.length > 0) {
    await Promise.all(
      ossEntries.map(async (entry) => {
        if (options.localStorageRoot) {
          updatedFiles[entry.fileId] = {
            ...entry.fileData,
            storageUrl: localStorageObjectUrl(
              options.localBaseUrl ?? "http://localhost:3001",
              entry.bucket,
              entry.objectPath,
            ),
          };
          return;
        }
        const { data, error } = await client.storage
          .from(entry.bucket)
          .createSignedUrl(entry.objectPath, 3600);
        if (error || !data?.signedUrl) {
          return;
        }
        updatedFiles[entry.fileId] = {
          ...entry.fileData,
          storageUrl: data.signedUrl,
        };
      }),
    );
  }

  // Older saves can contain image elements whose files map was cleared by an
  // early Excalidraw change event. Recover those files from the canvas folder
  // using the element's fileId, so the scene remains renderable after reload.
  if (canvas) {
    const missingFileIds = new Set(
      content.elements
        .filter(isRecord)
        .filter((element) => element.type === "image")
        .map((element) => element.fileId)
        .filter(
          (fileId): fileId is string =>
            typeof fileId === "string" && !updatedFiles[fileId],
        ),
    );

    if (missingFileIds.size > 0) {
      const folders = [
        `${canvas.workspaceId}/canvas-files/${canvas.canvasId}`,
        `canvas-files/${canvas.canvasId}`,
      ];
      for (const folder of folders) {
        const objects = options.localStorageRoot
          ? (
              await listLocalAssetNames(
                options.localStorageRoot,
                CANVAS_FILES_BUCKET,
                folder,
              )
            ).map((name) => ({ name }))
          : ((
              await client.storage
                .from(CANVAS_FILES_BUCKET)
                .list(folder, { limit: 1000 })
            ).data ?? []);
        for (const object of objects) {
          const fileId = [...missingFileIds].find((id) =>
            object.name.startsWith(`${id}.`),
          );
          if (!fileId) continue;
          const objectPath = `${folder}/${object.name}`;
          const storageUrl = options.localStorageRoot
            ? localStorageObjectUrl(
                options.localBaseUrl ?? "http://localhost:3001",
                CANVAS_FILES_BUCKET,
                objectPath,
              )
            : (
                await client.storage
                  .from(CANVAS_FILES_BUCKET)
                  .createSignedUrl(objectPath, 3600)
              ).data?.signedUrl;
          if (!storageUrl) continue;
          updatedFiles[fileId] = {
            id: fileId,
            dataURL: `${OSS_MARKER_PREFIX}${CANVAS_FILES_BUCKET}/${objectPath}`,
            storageUrl,
            mimeType: mimeFromFilename(object.name),
          };
          missingFileIds.delete(fileId);
        }
        if (missingFileIds.size === 0) break;
      }
    }

    // Generated images are also persisted in project-assets and linked to the
    // canvas through their successful background job. Recover them by title
    // when an older save dropped the files map before the canvas-file copy.
    const missingGeneratedElements = content.elements
      .filter(isRecord)
      .filter(
        (element) =>
          element.type === "image" &&
          typeof element.fileId === "string" &&
          !updatedFiles[element.fileId] &&
          isRecord(element.customData) &&
          typeof element.customData.title === "string",
      );
    const missingSourceElements = content.elements
      .filter(isRecord)
      .filter(
        (element) =>
          element.type === "image" &&
          typeof element.fileId === "string" &&
          !updatedFiles[element.fileId] &&
          (!isRecord(element.customData) ||
            typeof element.customData.title !== "string"),
      );

    if (
      !canvas.filesRecovered &&
      (missingGeneratedElements.length > 0 ||
        missingSourceElements.length === 1)
    ) {
      // Check cache first to avoid repeated queries
      const cacheKey = `${canvas.canvasId}:${canvas.version}`;
      const cached = recoveryCache.get(cacheKey);
      const now = Date.now();

      if (cached && now - cached.timestamp < RECOVERY_CACHE_TTL) {
        structuredLogger.info("canvas_recovery_cache_hit", {
          canvasId: canvas.canvasId,
        });
        Object.assign(updatedFiles, cached.files);
      } else {
        const startTime = Date.now();
        const recoveryMetrics = {
          canvasId: canvas.canvasId,
          missingCount: missingGeneratedElements.length,
          jobsQueried: 0,
          filesRecovered: 0,
          durationMs: 0,
        };

        const { data: jobs, error: jobsError } = await client
          .from("background_jobs")
          .select("id, created_at, payload, result")
          .eq("canvas_id", canvas.canvasId)
          .eq("job_type", "image_generation")
          .eq("status", "succeeded")
          .order("created_at", { ascending: false })
          .limit(1000);

        recoveryMetrics.jobsQueried = jobs?.length ?? 0;

        if (!jobsError) {
          const usedJobs = new Set<string>();
          for (const element of missingGeneratedElements) {
            const fileId = element.fileId;
            if (!isRecord(element.customData)) continue;
            const title = element.customData.title;
            if (typeof fileId !== "string") continue;
            const job = (jobs ?? []).find((candidate) => {
              if (usedJobs.has(candidate.id)) return false;
              const payload = isRecord(candidate.payload)
                ? candidate.payload
                : null;
              return payload?.title === title;
            });
            if (!job) continue;

            const result = isRecord(job.result) ? job.result : null;
            const objectPath = result?.object_path;
            if (typeof objectPath !== "string" || !objectPath) continue;

            const storageUrl = options.localStorageRoot
              ? localStorageObjectUrl(
                  options.localBaseUrl ?? "http://localhost:3001",
                  "project-assets",
                  objectPath,
                )
              : (
                  await client.storage
                    .from("project-assets")
                    .createSignedUrl(objectPath, 3600)
                ).data?.signedUrl;
            if (!storageUrl) continue;

            usedJobs.add(job.id);
            updatedFiles[fileId] = {
              id: fileId,
              dataURL: `${OSS_MARKER_PREFIX}project-assets/${objectPath}`,
              storageUrl,
              mimeType:
                typeof result?.mime_type === "string"
                  ? result.mime_type
                  : "image/png",
              created: Date.parse(job.created_at) || Date.now(),
            };
            canvas.recoveredFiles[fileId] = {
              id: fileId,
              dataURL: `${OSS_MARKER_PREFIX}project-assets/${objectPath}`,
              mimeType:
                typeof result?.mime_type === "string"
                  ? result.mime_type
                  : "image/png",
              created: Date.parse(job.created_at) || Date.now(),
            };
          }

          if (missingSourceElements.length === 1) {
            const sourceDataURL = (jobs ?? [])
              .flatMap((job) => {
                const payload = isRecord(job.payload) ? job.payload : null;
                return Array.isArray(payload?.input_images)
                  ? payload.input_images
                  : [];
              })
              .find(
                (value): value is string =>
                  typeof value === "string" && value.startsWith("data:"),
              );
            const sourceElement = missingSourceElements[0];
            const sourceFileId = sourceElement?.fileId;
            if (typeof sourceFileId === "string" && sourceDataURL) {
              updatedFiles[sourceFileId] = {
                id: sourceFileId,
                dataURL: sourceDataURL,
                mimeType:
                  sourceDataURL.match(/^data:([^;,]+)/)?.[1] ?? "image/png",
                created: Date.now(),
              };
              canvas.recoveredFiles[sourceFileId] = {
                id: sourceFileId,
                dataURL: sourceDataURL,
                mimeType:
                  sourceDataURL.match(/^data:([^;,]+)/)?.[1] ?? "image/png",
                created: Date.now(),
              };
            }
          }

          const allRecovered =
            missingGeneratedElements.every(
              (element) =>
                typeof element.fileId === "string" &&
                !!updatedFiles[element.fileId],
            ) &&
            (missingSourceElements.length !== 1 ||
              (typeof missingSourceElements[0]?.fileId === "string" &&
                !!updatedFiles[missingSourceElements[0].fileId]));
          if (!jobsError && Object.keys(canvas.recoveredFiles).length > 0) {
            await client
              .from("canvases")
              .update({
                recovered_files: canvas.recoveredFiles as unknown as Json,
                files_recovered: allRecovered,
              })
              .eq("id", canvas.canvasId)
              .eq("version", canvas.version);
          }
        }

        // Calculate recovery metrics and log if slow
        recoveryMetrics.filesRecovered =
          Object.keys(updatedFiles).length -
          Object.keys(content.files ?? {}).length;
        recoveryMetrics.durationMs = Date.now() - startTime;

        if (recoveryMetrics.durationMs > 1000) {
          structuredLogger.warn("canvas_recovery_slow", recoveryMetrics);
        }

        // Cache recovered files for future requests
        if (recoveryMetrics.filesRecovered > 0) {
          const recoveredFiles: CanvasFileRecord = {};
          for (const [fileId, file] of Object.entries(updatedFiles)) {
            if (!(fileId in (content.files ?? {}))) {
              recoveredFiles[fileId] = file;
            }
          }
          recoveryCache.set(cacheKey, {
            files: recoveredFiles,
            timestamp: Date.now(),
          });

          // Cleanup old cache entries (prevent memory leak)
          if (recoveryCache.size > 1000) {
            const oldestKey = Array.from(recoveryCache.keys())[0];
            if (oldestKey) {
              recoveryCache.delete(oldestKey);
            }
          }
        }
      }
    }
  }

  return {
    ...content,
    files: updatedFiles,
  };
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function validateRecoveredFile(value: unknown): value is CanvasFile {
  return (
    isRecord(value) &&
    (typeof value.dataURL === "string" || typeof value.storageUrl === "string")
  );
}

function failCanvasSave(
  canvasId: string,
  stage: string,
  error: { code?: string; message: string; details?: string } | null,
  logger?: Pick<FastifyBaseLogger, "error">,
): never {
  logger?.error(
    {
      canvasId,
      stage,
      code: error?.code,
      message: error?.message,
      details: error?.details,
    },
    "canvas.save failed",
  );
  throw new CanvasServiceError(
    "canvas_save_failed",
    "Unable to save canvas.",
    500,
  );
}

function parseDataURL(dataURL: string): { buffer: Buffer; mimeType: string } {
  // Format: data:[<mediatype>][;base64],<data>
  const match = dataURL.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) {
    throw new Error("Invalid data URL");
  }
  const [, mimeType, encoded] = match;
  if (!mimeType || !encoded) throw new Error("Invalid data URL");
  return {
    mimeType,
    buffer: Buffer.from(encoded, "base64"),
  };
}

function mimeToExt(mimeType: string): string {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/svg+xml":
      return "svg";
    case "image/gif":
      return "gif";
    default:
      return "bin";
  }
}

function mimeFromFilename(filename: string): string {
  switch (filename.split(".").pop()?.toLowerCase()) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "svg":
      return "image/svg+xml";
    default:
      return "image/png";
  }
}
