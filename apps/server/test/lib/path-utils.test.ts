import { describe, expect, it } from "vitest";
import {
  PathValidationError,
  buildSafeStoragePath,
  sanitizeFileId,
  validateFileExtension,
} from "../../src/lib/path-utils.js";

describe("sanitizeFileId", () => {
  it("should allow safe characters", () => {
    expect(sanitizeFileId("abc123_-")).toBe("abc123_-");
  });

  it("should replace path traversal attempts", () => {
    expect(sanitizeFileId("../../../etc/passwd")).toBe("_________etc_passwd");
  });

  it("should replace special characters", () => {
    expect(sanitizeFileId("file@name#test")).toBe("file_name_test");
  });

  it("should prevent null bytes", () => {
    expect(sanitizeFileId("file\x00.txt")).toBe("file__txt");
  });

  it("should prevent files starting with dot", () => {
    expect(sanitizeFileId(".hidden")).toBe("_hidden");
  });

  it("should reject empty strings", () => {
    expect(() => sanitizeFileId("")).toThrow(PathValidationError);
    expect(() => sanitizeFileId("")).toThrow(
      "File ID must be a non-empty string",
    );
  });

  it("should reject non-string values", () => {
    expect(() => sanitizeFileId(null as unknown as string)).toThrow(
      PathValidationError,
    );
    expect(() => sanitizeFileId(123 as unknown as string)).toThrow(
      PathValidationError,
    );
  });

  it("should reject overly long file IDs", () => {
    const longId = "a".repeat(256);
    expect(() => sanitizeFileId(longId)).toThrow(PathValidationError);
    expect(() => sanitizeFileId(longId)).toThrow("exceeds maximum length");
  });
});

describe("validateFileExtension", () => {
  it("should accept valid image extensions", () => {
    expect(() => validateFileExtension("png")).not.toThrow();
    expect(() => validateFileExtension("jpg")).not.toThrow();
    expect(() => validateFileExtension("jpeg")).not.toThrow();
    expect(() => validateFileExtension("gif")).not.toThrow();
    expect(() => validateFileExtension("webp")).not.toThrow();
    expect(() => validateFileExtension("svg")).not.toThrow();
  });

  it("should accept valid video extensions", () => {
    expect(() => validateFileExtension("mp4")).not.toThrow();
    expect(() => validateFileExtension("webm")).not.toThrow();
    expect(() => validateFileExtension("mov")).not.toThrow();
  });

  it("should be case insensitive", () => {
    expect(() => validateFileExtension("PNG")).not.toThrow();
    expect(() => validateFileExtension("JPG")).not.toThrow();
  });

  it("should accept extensions with leading dot", () => {
    expect(() => validateFileExtension(".png")).not.toThrow();
  });

  it("should reject disallowed extensions", () => {
    expect(() => validateFileExtension("exe")).toThrow(PathValidationError);
    expect(() => validateFileExtension("sh")).toThrow(PathValidationError);
    expect(() => validateFileExtension("bin")).toThrow(PathValidationError);
  });
});

describe("buildSafeStoragePath", () => {
  it("should build valid storage path", () => {
    const path = buildSafeStoragePath("ws123", "canvas456", "file789", "png");
    expect(path).toBe("ws123/canvas-files/canvas456/file789.png");
  });

  it("should sanitize all path components", () => {
    const path = buildSafeStoragePath(
      "ws/../etc",
      "canvas@123",
      "file#456",
      "png",
    );
    expect(path).toBe("ws____etc/canvas-files/canvas_123/file_456.png");
  });

  it("should normalize extension", () => {
    const path = buildSafeStoragePath("ws", "canvas", "file", ".PNG");
    expect(path).toBe("ws/canvas-files/canvas/file.png");
  });

  it("should reject invalid extensions", () => {
    expect(() => buildSafeStoragePath("ws", "canvas", "file", "exe")).toThrow(
      PathValidationError,
    );
  });

  it("should reject invalid file IDs", () => {
    expect(() => buildSafeStoragePath("ws", "canvas", "", "png")).toThrow(
      PathValidationError,
    );
  });
});
