// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageMentionPicker } from "../src/components/canvas-image-picker";
import { getCanvasImageItems } from "../src/lib/canvas-transform";
import type { ExcalidrawElement } from "../src/lib/excalidraw-types";

const element: ExcalidrawElement = {
  id: "element-1",
  type: "image",
  fileId: "file-1",
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  customData: { title: "Company logo" },
};

describe("canvas image candidates", () => {
  afterEach(cleanup);
  it("uses the signed storage URL while Excalidraw is restoring files", () => {
    const items = getCanvasImageItems(
      [element],
      {},
      {
        "file-1": {
          storageUrl: "https://example.test/signed.png",
          mimeType: "image/webp",
        },
      },
    );
    expect(items).toEqual([
      {
        kind: "canvas-image",
        id: element.id,
        assetId: element.id,
        name: "Company logo",
        url: "https://example.test/signed.png",
        thumbnailUrl: "https://example.test/signed.png",
        mimeType: "image/webp",
      },
    ]);
    render(
      <MessageMentionPicker
        items={items}
        query="logo"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("img", { name: "Company logo" })).toHaveAttribute(
      "src",
      "https://example.test/signed.png",
    );
  });
  it("prefers the current data URL and excludes deleted or unresolved files", () => {
    const items = getCanvasImageItems(
      [
        element,
        { ...element, id: "deleted", isDeleted: true },
        { ...element, id: "missing", fileId: "missing" },
      ],
      {
        "file-1": {
          id: "file-1",
          dataURL: "data:image/png;base64,AA==",
          mimeType: "image/png",
          created: 0,
        },
      },
      { "file-1": { storageUrl: "https://example.test/stale.png" } },
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.url).toBe("data:image/png;base64,AA==");
  });
});
