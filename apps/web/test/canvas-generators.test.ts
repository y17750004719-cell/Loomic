// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
  createExcalidrawImageElement,
  fetchAsDataURL,
  insertImageOnCanvas,
  isVideoUrl,
  scaleToFit,
} from "../src/lib/canvas-elements";
import {
  createImageGeneratorElement,
  deleteImageGeneratorElement,
  getGenerationDimensions,
  getDisplayDimensions as getImageDisplayDimensions,
  getImageGeneratorData,
  isImageGeneratorElement,
  resizeImageGeneratorElement,
  updateImageGeneratorElement,
} from "../src/lib/canvas-image-generator";
import {
  createVideoGeneratorElement,
  deleteVideoGeneratorElement,
  getDisplayDimensions as getVideoDisplayDimensions,
  getVideoGeneratorData,
  isVideoGeneratorElement,
  resizeVideoGeneratorElement,
  updateVideoGeneratorElement,
} from "../src/lib/canvas-video-generator";
import type {
  ExcalidrawAppState,
  ExcalidrawElement,
} from "../src/lib/excalidraw-types";
import { getAssetUrl } from "../src/lib/server-api";

vi.mock("../src/lib/server-api", () => ({
  getAssetUrl: vi.fn(),
}));

const appState = (): ExcalidrawAppState => ({
  scrollX: 0,
  scrollY: 0,
  width: 1000,
  height: 800,
  zoom: { value: 1 },
  activeTool: { type: "selection" },
});

describe("canvas generator and element helpers", () => {
  it("handles URLs, scaling, viewport placement and generator dimensions", () => {
    expect(isVideoUrl("https://cdn.test/clip.MP4?download=1")).toBe(true);
    expect(isVideoUrl("not a url clip.webm")).toBe(true);
    expect(isVideoUrl("https://cdn.test/image.png")).toBe(false);
    expect(scaleToFit(1600, 800, 600)).toEqual({ width: 600, height: 300 });
    expect(getImageDisplayDimensions("16:9")).toEqual({
      width: 400,
      height: 225,
    });
    expect(getGenerationDimensions("1:1", "ultra")).toEqual({
      width: 4096,
      height: 4096,
    });
    expect(getVideoDisplayDimensions("9:16")).toEqual({
      width: 225,
      height: 400,
    });
    expect(
      createExcalidrawImageElement({
        fileId: "file-1",
        x: 1,
        y: 2,
        width: 3,
        height: 4,
        title: "Title",
      }),
    ).toMatchObject({
      type: "image",
      fileId: "file-1",
      customData: { title: "Title" },
    });
  });

  it("creates and updates image generator placeholders", () => {
    let elements: ExcalidrawElement[] = [];
    const api = {
      getAppState: appState,
      getSceneElements: () => elements,
      updateScene: vi.fn(({ elements: next }) => {
        elements = next;
      }),
    };
    const getElement = () => {
      const element = elements[0];
      if (!element) throw new Error("generator element was not created");
      return element;
    };
    const id = createImageGeneratorElement(api);
    expect(isImageGeneratorElement(getElement())).toBe(true);
    expect(getImageGeneratorData(getElement())).toMatchObject({
      status: "idle",
      model: "change2pro/image-openai:gpt-image-2",
    });
    updateImageGeneratorElement(api, id, {
      prompt: "Poster",
      status: "completed",
    });
    expect(getImageGeneratorData(getElement())).toMatchObject({
      prompt: "Poster",
      status: "completed",
    });
    resizeImageGeneratorElement(api, id, "16:9");
    expect(getImageGeneratorData(getElement())).toMatchObject({
      aspectRatio: "16:9",
    });
    deleteImageGeneratorElement(api, id);
    expect(getElement().isDeleted).toBe(true);
  });

  it("creates and updates video generator placeholders", () => {
    let elements: ExcalidrawElement[] = [];
    const api = {
      getAppState: appState,
      getSceneElements: () => elements,
      updateScene: vi.fn(({ elements: next }) => {
        elements = next;
      }),
    };
    const getElement = () => {
      const element = elements[0];
      if (!element) throw new Error("generator element was not created");
      return element;
    };
    const id = createVideoGeneratorElement(api, {
      aspectRatio: "9:16",
      duration: 8,
    });
    expect(isVideoGeneratorElement(getElement())).toBe(true);
    expect(getVideoGeneratorData(getElement())).toMatchObject({
      duration: 8,
      aspectRatio: "9:16",
    });
    updateVideoGeneratorElement(api, id, { prompt: "Clip" });
    resizeVideoGeneratorElement(api, id, "16:9");
    expect(getVideoGeneratorData(getElement())).toMatchObject({
      prompt: "Clip",
      aspectRatio: "16:9",
    });
    deleteVideoGeneratorElement(api, id);
    expect(getElement().isDeleted).toBe(true);
  });

  it("fetches local asset files directly without sending them through the external proxy", async () => {
    vi.stubEnv("NEXT_PUBLIC_SERVER_BASE_URL", "http://localhost:3001");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["image"], { type: "image/png" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      for (const path of [
        "/api/uploads/asset-1/file",
        "/api/local-files/project-assets/image.png",
      ]) {
        const url = `http://localhost:3001${path}`;
        await fetchAsDataURL(url);
        expect(fetchMock).toHaveBeenLastCalledWith(url);
      }
      const external = "https://other.test/api/uploads/asset-1/file";
      await fetchAsDataURL(external);
      expect(fetchMock).toHaveBeenLastCalledWith(
        `http://localhost:3001/api/proxy-image?url=${encodeURIComponent(external)}`,
      );
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("converts proxied images and refreshes expired asset URLs once", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        blob: async () => new Blob(["image"], { type: "image/png" }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({ error: "expired" }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({ error: "expired" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        blob: async () => new Blob(["image"], { type: "image/png" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchAsDataURL("https://cdn.test/image.png")).resolves.toMatch(
      /^data:image\/png/,
    );
    await expect(
      fetchAsDataURL("https://cdn.test/expired.png"),
    ).rejects.toThrow("expired");

    vi.mocked(getAssetUrl).mockResolvedValue({
      url: "https://cdn.test/refreshed.png",
    } as never);
    const addFiles = vi.fn();
    let elements: ExcalidrawElement[] = [];
    const api = {
      addFiles,
      getAppState: appState,
      getSceneElements: () => elements,
      updateScene: vi.fn(({ elements: next }) => {
        elements = next ?? [];
      }),
    };
    await insertImageOnCanvas(
      api,
      {
        assetId: "asset-1",
        height: 1000,
        mimeType: "image/png",
        title: "Refreshed",
        url: "https://cdn.test/expired.png",
        width: 1000,
      } as never,
      "token",
    );
    expect(getAssetUrl).toHaveBeenCalledWith("token", "asset-1");
    expect(addFiles).toHaveBeenCalledOnce();
    expect(elements).toHaveLength(1);
  });
});
