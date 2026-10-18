import { describe, expect, it } from "vitest";
import {
  isCanvasFile,
  validateCanvasContent,
} from "../../../src/features/canvas/type-guards.js";

describe("isCanvasFile", () => {
  it("should accept valid file with dataURL", () => {
    expect(
      isCanvasFile({
        id: "file1",
        dataURL: "data:image/png;base64,iVBORw0KG",
        mimeType: "image/png",
      }),
    ).toBe(true);
  });

  it("should accept valid file with storageUrl", () => {
    expect(
      isCanvasFile({
        id: "file1",
        storageUrl: "https://storage.supabase.co/file.png",
        mimeType: "image/png",
      }),
    ).toBe(true);
  });

  it("should accept file with both dataURL and storageUrl", () => {
    expect(
      isCanvasFile({
        id: "file1",
        dataURL: "data:image/png;base64,iVBORw0KG",
        storageUrl: "https://storage.supabase.co/file.png",
        mimeType: "image/png",
      }),
    ).toBe(true);
  });

  it("should accept file with extra properties", () => {
    expect(
      isCanvasFile({
        id: "file1",
        dataURL: "data:image/png;base64,iVBORw0KG",
        mimeType: "image/png",
        created: Date.now(),
        customProp: "value",
      }),
    ).toBe(true);
  });

  it("should reject file without dataURL or storageUrl", () => {
    expect(
      isCanvasFile({
        id: "file1",
        mimeType: "image/png",
      }),
    ).toBe(false);
  });

  it("should reject file with empty dataURL", () => {
    expect(
      isCanvasFile({
        id: "file1",
        dataURL: "",
        mimeType: "image/png",
      }),
    ).toBe(false);
  });

  it("should reject file with invalid mimeType type", () => {
    expect(
      isCanvasFile({
        id: "file1",
        dataURL: "data:image/png;base64,iVBORw0KG",
        mimeType: 123, // Should be string
      }),
    ).toBe(false);
  });

  it("should reject non-object values", () => {
    expect(isCanvasFile(null)).toBe(false);
    expect(isCanvasFile(undefined)).toBe(false);
    expect(isCanvasFile("string")).toBe(false);
    expect(isCanvasFile(123)).toBe(false);
    expect(isCanvasFile([])).toBe(false);
  });
});

describe("validateCanvasContent", () => {
  it("should accept valid minimal content", () => {
    expect(() =>
      validateCanvasContent({
        elements: [],
        appState: {},
        files: {},
      }),
    ).not.toThrow();
  });

  it("should accept valid content with elements", () => {
    expect(() =>
      validateCanvasContent({
        elements: [
          { id: "1", type: "rectangle", x: 0, y: 0, width: 100, height: 50 },
        ],
        appState: { viewBackgroundColor: "#fff" },
        files: {},
      }),
    ).not.toThrow();
  });

  it("should accept valid content with files", () => {
    expect(() =>
      validateCanvasContent({
        elements: [],
        appState: {},
        files: {
          file1: {
            id: "file1",
            dataURL: "data:image/png;base64,iVBORw0KG",
            mimeType: "image/png",
          },
        },
      }),
    ).not.toThrow();
  });

  it("should reject missing elements", () => {
    expect(() =>
      validateCanvasContent({
        appState: {},
        files: {},
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCanvasContent({
        appState: {},
        files: {},
      }),
    ).toThrow("elements must be an array");
  });

  it("should reject non-array elements", () => {
    expect(() =>
      validateCanvasContent({
        elements: "not an array",
        appState: {},
        files: {},
      }),
    ).toThrow(TypeError);
  });

  it("should reject missing appState", () => {
    expect(() =>
      validateCanvasContent({
        elements: [],
        files: {},
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCanvasContent({
        elements: [],
        files: {},
      }),
    ).toThrow("appState must be an object");
  });

  it("should reject non-object appState", () => {
    expect(() =>
      validateCanvasContent({
        elements: [],
        appState: "not an object",
        files: {},
      }),
    ).toThrow(TypeError);
  });

  it("should reject missing files", () => {
    expect(() =>
      validateCanvasContent({
        elements: [],
        appState: {},
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCanvasContent({
        elements: [],
        appState: {},
      }),
    ).toThrow("files must be an object");
  });

  it("should reject non-object files", () => {
    expect(() =>
      validateCanvasContent({
        elements: [],
        appState: {},
        files: [],
      }),
    ).toThrow(TypeError);
  });

  it("should reject invalid file data", () => {
    expect(() =>
      validateCanvasContent({
        elements: [],
        appState: {},
        files: {
          file1: {
            // Missing dataURL and storageUrl
            mimeType: "image/png",
          },
        },
      }),
    ).toThrow(TypeError);
    expect(() =>
      validateCanvasContent({
        elements: [],
        appState: {},
        files: {
          file1: {
            mimeType: "image/png",
          },
        },
      }),
    ).toThrow("Invalid file data");
  });

  it("should reject non-object content", () => {
    expect(() => validateCanvasContent(null)).toThrow(TypeError);
    expect(() => validateCanvasContent(undefined)).toThrow(TypeError);
    expect(() => validateCanvasContent("string")).toThrow(TypeError);
    expect(() => validateCanvasContent([])).toThrow(TypeError);
  });
});
