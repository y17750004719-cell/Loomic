// TODO: Install file-type package: pnpm install file-type@19.0.0
// Fallback implementation until file-type is installed

import { structuredLogger } from "../utils/structured-logger.js";

export const ALLOWED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "image/avif",
] as const;

export const ALLOWED_VIDEO_TYPES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
] as const;

const ALLOWED_MIME_TYPES = new Set<string>([
  ...ALLOWED_IMAGE_TYPES,
  ...ALLOWED_VIDEO_TYPES,
]);

export function hasSvgRoot(buffer: Buffer): boolean {
  const prefix = buffer.toString("utf8", 0, 4096);
  return /^\s*(?:<\?xml\s[^?]*\?>\s*)?(?:<!--(?:(?!-->)[\s\S])*-->\s*)*<svg(?=[\s>/])/.test(
    prefix,
  );
}

export async function detectImageMimeType(
  buffer: Buffer,
  rasterMimeTypes: readonly string[] = ALLOWED_IMAGE_TYPES,
): Promise<string | null> {
  try {
    const { fileTypeFromBuffer } = await import("file-type");
    const detected = await fileTypeFromBuffer(buffer);
    if (
      detected &&
      rasterMimeTypes.some(
        (mime) => mime !== "image/svg+xml" && mime === detected.mime,
      )
    )
      return detected.mime;
  } catch {
    // The local signatures below cover the image formats accepted here.
  }

  if (
    buffer.length >= 8 &&
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "image/png";
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  )
    return "image/jpeg";
  if (/^GIF8[79]a/.test(buffer.toString("ascii", 0, 6))) return "image/gif";
  if (
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  )
    return "image/webp";
  if (
    buffer.toString("ascii", 4, 8) === "ftyp" &&
    /^(?:avif|avis)$/.test(buffer.toString("ascii", 8, 12))
  )
    return "image/avif";
  return hasSvgRoot(buffer) ? "image/svg+xml" : null;
}

export class FileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileValidationError";
  }
}

/**
 * 基础 magic bytes 验证（fallback）
 */
function validateMagicBytes(buffer: Buffer, declaredMimeType: string): boolean {
  const magicBytes = buffer.slice(0, 8);

  // PNG: 89 50 4E 47
  if (declaredMimeType === "image/png") {
    return magicBytes[0] === 0x89 && magicBytes[1] === 0x50;
  }

  // JPEG: FF D8 FF
  if (declaredMimeType === "image/jpeg") {
    return magicBytes[0] === 0xff && magicBytes[1] === 0xd8;
  }

  // GIF: 47 49 46 38
  if (declaredMimeType === "image/gif") {
    return magicBytes[0] === 0x47 && magicBytes[1] === 0x49;
  }

  // WebP: 52 49 46 46
  if (declaredMimeType === "image/webp") {
    return magicBytes[0] === 0x52 && magicBytes[1] === 0x49;
  }

  // MP4: starts with ftyp
  if (declaredMimeType === "video/mp4") {
    const header = buffer.toString("ascii", 4, 8);
    return header === "ftyp";
  }

  // WebM: 1A 45 DF A3
  if (declaredMimeType === "video/webm") {
    return magicBytes[0] === 0x1a && magicBytes[1] === 0x45;
  }

  // MOV: also uses ftyp
  if (declaredMimeType === "video/quicktime") {
    const header = buffer.toString("ascii", 4, 8);
    return header === "ftyp" || header === "moov";
  }

  return true; // 允许通过，但记录警告
}

/**
 * 验证文件内容的真实类型（基于 magic bytes）
 *
 * NOTE: This is a fallback implementation using basic magic bytes checking.
 * Install file-type@19.0.0 for more robust validation.
 */
export async function validateFileType(
  buffer: Buffer,
  declaredMimeType: string,
): Promise<void> {
  // 检查声明的 MIME type 是否在允许列表中
  if (!ALLOWED_MIME_TYPES.has(declaredMimeType)) {
    throw new FileValidationError(
      `MIME type ${declaredMimeType} is not allowed`,
    );
  }

  // SVG 特殊处理
  if (declaredMimeType === "image/svg+xml") {
    if (!hasSvgRoot(buffer)) {
      throw new FileValidationError("File is not a valid SVG");
    }
    return;
  }

  // 尝试使用 file-type (如果已安装)
  try {
    const { fileTypeFromBuffer } = await import("file-type");
    const detectedType = await fileTypeFromBuffer(buffer);

    if (!detectedType) {
      throw new FileValidationError("Could not detect file type");
    }

    if (detectedType.mime !== declaredMimeType) {
      throw new FileValidationError(
        `File type mismatch: declared ${declaredMimeType}, detected ${detectedType.mime}`,
      );
    }
  } catch (error: unknown) {
    // file-type 未安装或失败，使用 fallback
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ERR_MODULE_NOT_FOUND"
    ) {
      structuredLogger.warn("file_type_package_missing");

      // 使用基础验证
      if (!validateMagicBytes(buffer, declaredMimeType)) {
        throw new FileValidationError(
          `File type validation failed for ${declaredMimeType}`,
        );
      }
    } else {
      // 其他错误（如类型不匹配）需要抛出
      throw error;
    }
  }
}

/**
 * 验证文件大小
 */
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export function validateFileSize(size: number): void {
  if (size > MAX_FILE_SIZE) {
    throw new FileValidationError(
      `File size ${size} exceeds maximum of ${MAX_FILE_SIZE} bytes`,
    );
  }
}
