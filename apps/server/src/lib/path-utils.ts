const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_FILENAME_LENGTH = 255;

export class PathValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathValidationError";
  }
}

/**
 * 清理文件ID，移除所有非字母数字字符
 */
export function sanitizeFileId(fileId: string): string {
  if (typeof fileId !== "string" || fileId.length === 0) {
    throw new PathValidationError("File ID must be a non-empty string");
  }

  if (fileId.length > MAX_FILENAME_LENGTH) {
    throw new PathValidationError(
      `File ID exceeds maximum length of ${MAX_FILENAME_LENGTH}`,
    );
  }

  // 替换不安全字符为下划线
  const sanitized = fileId.replace(/[^a-zA-Z0-9_-]/g, "_");

  // 防止以点开头（隐藏文件）
  if (sanitized.startsWith(".")) {
    return `_${sanitized.slice(1)}`;
  }

  return sanitized;
}

/**
 * 验证文件扩展名是否在允许列表中
 */
const ALLOWED_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "mp4",
  "webm",
  "mov",
]);

export function validateFileExtension(ext: string): void {
  const normalized = ext.toLowerCase().replace(/^\./, "");

  if (!ALLOWED_EXTENSIONS.has(normalized)) {
    throw new PathValidationError(`File extension .${ext} is not allowed`);
  }
}

/**
 * 构建安全的存储路径
 */
export function buildSafeStoragePath(
  workspaceId: string,
  canvasId: string,
  fileId: string,
  extension: string,
): string {
  // 验证所有组件
  const safeWorkspaceId = sanitizeFileId(workspaceId);
  const safeCanvasId = sanitizeFileId(canvasId);
  const safeFileId = sanitizeFileId(fileId);

  validateFileExtension(extension);
  const safeExt = extension.toLowerCase().replace(/^\./, "");

  return `${safeWorkspaceId}/canvas-files/${safeCanvasId}/${safeFileId}.${safeExt}`;
}
