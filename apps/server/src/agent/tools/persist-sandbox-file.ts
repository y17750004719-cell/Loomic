import { realpathSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import type { LocalClient } from "../../database/repositories.js";

import {
  localStorageObjectUrl,
  writeLocalAsset,
} from "../../features/uploads/upload-service.js";
import { getAgentConfigurable } from "../agent-config.js";

const MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB

const persistSandboxFileSchema = z.object({
  filePath: z
    .string()
    .describe(
      "Absolute path to the file in the sandbox directory (e.g., /tmp/loomic-sandbox/<runId>/output.png)",
    ),
  title: z
    .string()
    .optional()
    .describe("Optional human-readable title for the file"),
});

export type PersistSandboxFileDeps = {
  createUserClient: (accessToken: string) => LocalClient;
  localStorageRoot?: string;
  localBaseUrl?: string;
  sandboxDir?: string;
};

export function createPersistSandboxFileTool(deps: PersistSandboxFileDeps) {
  return tool(
    async (input, config) => {
      const configurable = getAgentConfigurable(config);
      const accessToken = configurable.access_token;
      const canvasId = configurable.canvas_id;

      if (!accessToken) {
        return "Error: No access token available. Cannot upload file.";
      }

      // Path traversal guard: restrict reads to sandbox directory.
      // Use realpathSync to resolve symlinks (macOS /tmp → /private/tmp).
      if (deps.sandboxDir) {
        try {
          const realFilePath = realpathSync(input.filePath);
          if (!realFilePath.startsWith(deps.sandboxDir)) {
            return "Error: filePath must be inside the sandbox directory.";
          }
        } catch {
          return "Error: filePath does not exist or is not accessible.";
        }
      }

      try {
        const fileStats = await stat(input.filePath);
        if (fileStats.size > MAX_FILE_SIZE) {
          return `Error: File too large (${fileStats.size} bytes). Maximum: ${MAX_FILE_SIZE} bytes.`;
        }

        const fileBuffer = await readFile(input.filePath);
        const ext = extname(input.filePath).toLowerCase();
        const mimeType = MIME_MAP[ext] ?? "application/octet-stream";
        const safeTitle = input.title
          ? input.title
              .replace(/[^a-zA-Z0-9_\u4e00-\u9fff-]/g, "_")
              .slice(0, 100)
          : null;
        const fileName = safeTitle
          ? `${safeTitle}${ext}`
          : basename(input.filePath);

        const client = deps.createUserClient(accessToken);

        // Resolve workspace ID from canvas for Storage RLS compliance.
        // RLS requires: storage.foldername(name)[1] = workspace_id
        let workspaceId: string | null = null;
        if (canvasId) {
          const { data: canvas } = await client
            .from("canvases")
            .select("project:projects(workspace_id)")
            .eq("id", canvasId)
            .single();
          const project = canvas?.project;
          workspaceId =
            typeof project === "object" &&
            project !== null &&
            "workspace_id" in project &&
            typeof project.workspace_id === "string"
              ? project.workspace_id
              : null;
        }

        const storagePath = workspaceId
          ? `${workspaceId}/generated/${Date.now()}-${fileName}`
          : `uploads/${Date.now()}-${fileName}`;
        let url: string;
        if (deps.localStorageRoot) {
          await writeLocalAsset(
            deps.localStorageRoot,
            "project-assets",
            storagePath,
            fileBuffer,
          );
          url = localStorageObjectUrl(
            deps.localBaseUrl ?? "http://localhost:3001",
            "project-assets",
            storagePath,
          );
        } else {
          const { data, error } = await client.storage
            .from("project-assets")
            .upload(storagePath, fileBuffer, {
              contentType: mimeType,
              upsert: false,
            });

          if (error) {
            return `Error uploading file: ${error.message}`;
          }

          const signedResult = await client.storage
            .from("project-assets")
            .createSignedUrl(data.path, 3600);

          if (signedResult.error || !signedResult.data) {
            return `Error creating signed URL: ${signedResult.error?.message ?? "unknown"}`;
          }
          url = signedResult.data.signedUrl;
        }

        return JSON.stringify({
          summary: `File uploaded successfully: ${fileName}`,
          url,
          path: storagePath,
          mimeType,
          size: fileBuffer.length,
        });
      } catch (err: unknown) {
        return `Error reading or uploading file: ${
          err instanceof Error ? err.message : String(err)
        }`;
      }
    },
    {
      name: "persist_sandbox_file",
      description:
        "Upload a file generated in the sandbox (e.g., a PDF or PNG created by Python code execution) " +
        "to persistent storage. Returns a signed URL the user can access. " +
        "Use this after execute() produces an output file you want to share with the user.",
      schema: persistSandboxFileSchema,
    },
  );
}
