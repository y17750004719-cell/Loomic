import { fileTypeFromBuffer } from "file-type";

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

export class FileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileValidationError";
  }
}

/**
 * 验证文件内容的真实类型（基于 magic bytes）
 */
export async function validateFileType(
  buffer: Buffer,
  declaredMimeType: string
): Promise<void> {
  // 检查声明的 MIME type 是否在允许列表中
  if (!ALLOWED_MIME_TYPES.has(declaredMimeType)) {
    throw new FileValidationError(
      `MIME type ${declaredMimeType} is not allowed`
    );
  }

  // SVG 特殊处理（file-type 无法识别 SVG）
  if (declaredMimeType === "image/svg+xml") {
    const content = buffer.toString("utf8", 0, Math.min(buffer.length, 512));
    if (!content.trim().startsWith("<svg") && !content.includes("<svg")) {
      throw new FileValidationError("File is not a valid SVG");
    }
    return;
  }

  // 验证真实文件类型
  const detectedType = await fileTypeFromBuffer(buffer);

  if (!detectedType) {
    throw new FileValidationError("Could not detect file type");
  }

  if (detectedType.mime !== declaredMimeType) {
    throw new FileValidationError(
      `File type mismatch: declared ${declaredMimeType}, detected ${detectedType.mime}`
    );
  }
}

/**
 * 验证文件大小
 */
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export function validateFileSize(size: number): void {
  if (size > MAX_FILE_SIZE) {
    throw new FileValidationError(
      `File size ${size} exceeds maximum of ${MAX_FILE_SIZE} bytes`
    );
  }
}
