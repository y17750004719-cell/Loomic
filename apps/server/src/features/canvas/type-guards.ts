import type { CanvasFile, CanvasContent } from "./types.js";

/**
 * 检查值是否为有效的 CanvasFile
 */
export function isCanvasFile(value: unknown): value is CanvasFile {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const file = value as Record<string, unknown>;

  // 至少需要 dataURL 或 storageUrl 之一
  const hasDataURL =
    typeof file.dataURL === "string" && file.dataURL.length > 0;
  const hasStorageURL =
    typeof file.storageUrl === "string" && file.storageUrl.length > 0;

  if (!hasDataURL && !hasStorageURL) {
    return false;
  }

  // 如果存在 mimeType，必须是字符串
  if (file.mimeType !== undefined && typeof file.mimeType !== "string") {
    return false;
  }

  return true;
}

/**
 * 验证 Canvas 内容结构
 */
export function validateCanvasContent(
  content: unknown
): content is CanvasContent {
  if (typeof content !== "object" || content === null) {
    throw new TypeError("Content must be an object");
  }

  const c = content as Record<string, unknown>;

  // 验证 elements
  if (!Array.isArray(c.elements)) {
    throw new TypeError("Content.elements must be an array");
  }

  // 验证 appState
  if (
    typeof c.appState !== "object" ||
    c.appState === null ||
    Array.isArray(c.appState)
  ) {
    throw new TypeError("Content.appState must be an object");
  }

  // 验证 files
  if (
    typeof c.files !== "object" ||
    c.files === null ||
    Array.isArray(c.files)
  ) {
    throw new TypeError("Content.files must be an object");
  }

  // 验证每个文件
  const files = c.files as Record<string, unknown>;
  for (const [fileId, fileData] of Object.entries(files)) {
    if (!isCanvasFile(fileData)) {
      throw new TypeError(`Invalid file data for fileId: ${fileId}`);
    }
  }

  return true;
}
