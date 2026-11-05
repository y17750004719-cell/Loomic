import { describe, expect, it } from "vitest";
import { convertSelectedElements } from "../src/lib/canvas-transform";
import type { ExcalidrawElement } from "../src/lib/excalidraw-types";

const image: ExcalidrawElement = {
  id: "image",
  type: "image",
  fileId: "file",
  x: 10,
  y: 20,
  width: 100,
  height: 80,
  customData: {
    title: "Current title",
    storageUrl: "https://example.test/current.png",
  },
};

describe("canvas selection conversion", () => {
  it("preserves image metadata while files are being restored", () => {
    expect(
      convertSelectedElements(
        [image],
        {},
        {
          file: {
            storageUrl: "https://example.test/stored.png",
            mimeType: "image/webp",
          },
        },
        { image: true },
      ),
    ).toEqual([
      {
        id: "image",
        type: "image",
        fileId: "file",
        x: 10,
        y: 20,
        width: 100,
        height: 80,
        name: "Current title",
        storageUrl: "https://example.test/current.png",
        mimeType: "image/webp",
      },
    ]);
  });

  it("uses restored file bytes and MIME type while keeping the durable storage URL", () => {
    expect(
      convertSelectedElements(
        [image],
        {
          file: {
            id: "file",
            dataURL: "data:image/png;base64,AA==",
            mimeType: "image/png",
            created: 0,
          },
        },
        {
          file: {
            storageUrl: "https://example.test/stored.png",
            mimeType: "image/webp",
          },
        },
        { image: true },
      ),
    ).toEqual([
      expect.objectContaining({
        dataUrl: "data:image/png;base64,AA==",
        mimeType: "image/png",
        storageUrl: "https://example.test/current.png",
      }),
    ]);
  });

  it("excludes deleted and unselected elements and retains text or unresolved geometry", () => {
    const elements: ExcalidrawElement[] = [
      image,
      { ...image, id: "deleted", isDeleted: true },
      { ...image, id: "missing", fileId: "missing", customData: {} },
      {
        id: "text",
        type: "text",
        text: "Selected text",
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      },
    ];
    expect(
      convertSelectedElements(
        elements,
        {},
        {},
        { deleted: true, missing: true, text: true },
      ),
    ).toEqual([
      {
        id: "missing",
        type: "image",
        fileId: "missing",
        x: 10,
        y: 20,
        width: 100,
        height: 80,
      },
      {
        id: "text",
        type: "text",
        text: "Selected text",
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      },
    ]);
    expect(convertSelectedElements(elements, {}, {})).toEqual([]);
  });
});
