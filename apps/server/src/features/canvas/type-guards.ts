import {
  type ElementConnection,
  elementConnectionSchema,
  getCanvasConnectionsError,
} from "@loomic/shared";
import { z } from "zod";

import type { CanvasContent, CanvasFile } from "./types.js";

const canvasFileSchema = z
  .object({
    id: z.string().optional(),
    dataURL: z.string().optional(),
    storageUrl: z.string().optional(),
    mimeType: z.string().optional(),
    created: z.number().optional(),
  })
  .passthrough()
  .refine((file) => Boolean(file.dataURL || file.storageUrl));

const canvasContentSchema: z.ZodType<CanvasContent> = z
  .object({
    elements: z.array(z.record(z.string(), z.unknown())),
    appState: z.record(z.string(), z.unknown()),
    files: z.record(z.string(), canvasFileSchema),
    connections: z
      .array(
        z.custom<ElementConnection>(
          (value) => elementConnectionSchema.safeParse(value).success,
        ),
      )
      .optional(),
  })
  .refine(
    (content) =>
      !getCanvasConnectionsError(content.elements, content.connections ?? []),
    { message: "Invalid canvas connections" },
  );

export function parseCanvasContent(content: unknown): CanvasContent {
  const normalized =
    typeof content === "object" && content !== null && !Array.isArray(content)
      ? {
          ...content,
          elements: "elements" in content ? content.elements : [],
          appState: "appState" in content ? content.appState : {},
          files: "files" in content ? content.files : {},
        }
      : content;
  return canvasContentSchema.parse(normalized);
}

/**
 * 检查值是否为有效的 CanvasFile
 */
export function isCanvasFile(value: unknown): value is CanvasFile {
  return canvasFileSchema.safeParse(value).success;
}

/**
 * 验证 Canvas 内容结构
 */
export function validateCanvasContent(
  content: unknown,
): content is CanvasContent {
  const result = canvasContentSchema.safeParse(content);
  if (!result.success) {
    const [section, fileId] = result.error.issues[0]?.path ?? [];
    throw new TypeError(
      section === "elements"
        ? "Content.elements must be an array"
        : section === "appState"
          ? "Content.appState must be an object"
          : section === "files" && typeof fileId === "string"
            ? `Invalid file data for fileId: ${fileId}`
            : section === "files"
              ? "Content.files must be an object"
              : (result.error.issues[0]?.message ?? "Invalid canvas content"),
    );
  }
  return true;
}
