import { describe, expect, it } from "vitest";
import {
  FileValidationError,
  detectImageMimeType,
  validateFileType,
} from "./file-validation.js";

describe("image MIME detection", () => {
  it.each([
    ["image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0x00])],
    [
      "image/png",
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ],
    ["image/webp", Buffer.from("RIFF0000WEBP", "ascii")],
    ["image/gif", Buffer.from("GIF89a", "ascii")],
    ["image/svg+xml", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
  ])("detects %s", async (mimeType, bytes) => {
    await expect(detectImageMimeType(bytes)).resolves.toBe(mimeType);
  });

  it("accepts a root SVG after the BOM, declaration and comments", async () => {
    const bytes = Buffer.from(
      '\uFEFF \n<?xml version="1.0"?>\n<!-- first -->\n<!-- second -->\n<svg/>',
    );
    await expect(detectImageMimeType(bytes)).resolves.toBe("image/svg+xml");
    await expect(
      validateFileType(bytes, "image/svg+xml"),
    ).resolves.toBeUndefined();
  });

  it.each([
    "<!DOCTYPE html><html><body><svg></svg></body></html>",
    "<!-- first --><html></html><!-- second --><svg/>",
    "<svgDocument/>",
  ])("rejects content without an SVG root: %s", async (content) => {
    const bytes = Buffer.from(content);
    await expect(detectImageMimeType(bytes)).resolves.toBeNull();
    await expect(validateFileType(bytes, "image/svg+xml")).rejects.toThrow(
      "File is not a valid SVG",
    );
  });

  it("keeps strict declared-type validation", async () => {
    await expect(
      validateFileType(Buffer.from([0xff, 0xd8, 0xff, 0x00]), "image/png"),
    ).rejects.toBeInstanceOf(FileValidationError);
  });
});
