// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useImageAttachments } from "../src/hooks/use-image-attachments";
import { uploadFile } from "../src/lib/server-api";

vi.mock("../src/lib/server-api", () => ({ uploadFile: vi.fn() }));

afterEach(cleanup);

describe("canvas image attachments", () => {
  const image = {
    assetId: "canvas-image",
    url: "https://example.test/image.webp",
    mimeType: "image/webp",
    name: "Canvas image",
  };

  it("reuses one attachment ID within the same event and refreshes metadata in place", () => {
    const { result } = renderHook(() => useImageAttachments("token"));
    let id = "";
    act(() => {
      id = result.current.addCanvasRef(image);
      expect(result.current.addCanvasRef(image)).toBe(id);
      expect(
        result.current.addCanvasRef({
          ...image,
          url: "https://example.test/refreshed.jpg",
          mimeType: "image/jpeg",
          name: "Renamed image",
        }),
      ).toBe(id);
      result.current.addCanvasRef({
        ...image,
        assetId: "second-image",
        name: "",
      });
    });
    expect(result.current.attachments).toHaveLength(2);
    expect(result.current.attachments[0]).toMatchObject({
      id,
      assetId: image.assetId,
      url: "https://example.test/refreshed.jpg",
      preview: "https://example.test/refreshed.jpg",
      mimeType: "image/jpeg",
      name: "Renamed image",
    });
    const unchanged = result.current.attachments;
    act(() => {
      result.current.addCanvasRef({
        ...image,
        assetId: "second-image",
        name: "",
      });
    });
    expect(result.current.attachments).toBe(unchanged);
  });

  it("allows an asset to be registered again immediately after removal or clearing", () => {
    const { result } = renderHook(() => useImageAttachments("token"));
    act(() => {
      result.current.addCanvasRef(image);
    });
    const firstId = result.current.attachments[0]?.id;
    if (!firstId) throw new Error("Expected attachment to be registered");
    act(() => {
      result.current.removeAttachment(firstId);
      result.current.addCanvasRef(image);
    });
    expect(result.current.attachments).toHaveLength(1);
    expect(result.current.attachments[0]?.id).not.toBe(firstId);
    act(() => {
      result.current.clearAll();
      result.current.addCanvasRef(image);
    });
    expect(result.current.readyAttachments).toEqual([
      { ...image, source: "canvas-ref" },
    ]);
  });

  it("releases an upload preview when files are added and cleared in one event", () => {
    const revoke = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: () => "blob:upload",
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revoke,
    });
    vi.mocked(uploadFile).mockReturnValue(new Promise<never>(() => {}));
    const { result } = renderHook(() => useImageAttachments("token"));
    act(() => {
      result.current.addFiles([
        new File(["image"], "upload.png", { type: "image/png" }),
      ]);
      result.current.clearAll();
    });
    expect(result.current.attachments).toEqual([]);
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:upload");
  });
});
