import { calculateImageSize } from "@loomic/shared";
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
  createExcalidrawImageElement,
  fetchAsDataURL,
  getConnectedImageInputs,
  getConnectedImageInputsWithIds,
  insertImageOnCanvas,
  isVideoUrl,
  replaceGeneratorWithMedia,
  scaleToFit,
} from "../src/lib/canvas-elements";
import {
  createImageGeneratorElement,
  deleteImageGeneratorElement,
  getDisplayDimensions as getImageDisplayDimensions,
  getImageGeneratorData,
  getStoredImageOutputOptions,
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
  ExcalidrawApi,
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
  it("removes old provider fields when saving settings so cleared values stay cleared after reopening", () => {
    let elements: ExcalidrawElement[] = [
      {
        id: "generator",
        type: "rectangle",
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        customData: {
          type: "image-generator",
          status: "idle",
          prompt: "Keep this prompt",
          model: "gpt-image-1.5",
          quality: "high",
          aspectRatio: "1:1",
          outputFormat: "png",
          background: "transparent",
        },
      },
    ];
    const api: Pick<ExcalidrawApi, "getSceneElements" | "updateScene"> = {
      getSceneElements: () => elements,
      updateScene: ({ elements: next }) => {
        if (next) elements = [...next];
      },
    };
    updateImageGeneratorElement(api, "generator", {
      providerOptions: undefined,
    });
    const element = elements[0];
    if (!element) throw new Error("Missing generator");
    const data = getImageGeneratorData(element);
    if (!data) throw new Error("Missing generator data");
    expect(data).not.toHaveProperty("background");
    expect(data.prompt).toBe("Keep this prompt");
    expect(getStoredImageOutputOptions(data)).toEqual({
      outputFormat: "png",
      providerOptions: undefined,
    });
  });
  it("handles URLs, scaling, viewport placement and generator dimensions", () => {
    expect(isVideoUrl("https://cdn.test/clip.MP4?download=1")).toBe(true);
    expect(isVideoUrl("not a url clip.webm")).toBe(true);
    expect(isVideoUrl("https://cdn.test/image.png")).toBe(false);
    expect(scaleToFit(1600, 800, 600)).toEqual({ width: 600, height: 300 });
    expect(getImageDisplayDimensions("16:9")).toEqual({
      width: 400,
      height: 225,
    });
    expect(calculateImageSize("square", "4k")).toEqual({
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
      quality: "high",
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
        expect(fetchMock).toHaveBeenLastCalledWith(url, {
          signal: expect.any(AbortSignal),
        });
      }
      const external = "https://other.test/api/uploads/asset-1/file";
      await fetchAsDataURL(external);
      expect(fetchMock).toHaveBeenLastCalledWith(
        `http://localhost:3001/api/proxy-image?url=${encodeURIComponent(external)}`,
        { signal: expect.any(AbortSignal) },
      );
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("aborts image conversion while a FileReader is still running", async () => {
    vi.stubEnv("NEXT_PUBLIC_SERVER_BASE_URL", "http://localhost:3001");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["image"], { type: "image/png" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    let reader: PendingFileReader | undefined;
    class PendingFileReader {
      result: string | ArrayBuffer | null = null;
      readyState = 1;
      onload: ((event: ProgressEvent<FileReader>) => unknown) | null = null;
      onerror: ((event: ProgressEvent<FileReader>) => unknown) | null = null;
      onabort: ((event: ProgressEvent<FileReader>) => unknown) | null = null;
      readAsDataURL = vi.fn(() => {
        reader = this;
      });
      abort = vi.fn(() => {
        this.readyState = 2;
        this.onabort?.({} as ProgressEvent<FileReader>);
      });
    }
    vi.stubGlobal("FileReader", PendingFileReader);
    const controller = new AbortController();
    try {
      const conversion = fetchAsDataURL(
        "https://cdn.test/image.png",
        controller.signal,
      );
      for (let attempt = 0; attempt < 5 && !reader; attempt++)
        await Promise.resolve();
      expect(reader).toBeDefined();
      expect(fetchMock).toHaveBeenCalledWith(expect.any(String), {
        signal: expect.any(AbortSignal),
      });
      controller.abort();
      await expect(conversion).rejects.toMatchObject({ name: "AbortError" });
      expect(reader?.abort).toHaveBeenCalledOnce();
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
  it("resolves live connection inputs and rejects generators without an output image", () => {
    const edge = {
      id: "edge",
      fromElementId: "source",
      toElementId: "generator",
      dataType: "image",
    };
    const source = {
      id: "source",
      type: "image",
      fileId: "file",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      customData: { connections: [edge] },
    };
    const generator = {
      ...source,
      id: "generator",
      type: "rectangle",
      customData: { type: "image-generator" },
    };
    let elements: ExcalidrawElement[] = [source, generator];
    const api = {
      getSceneElements: () => elements,
      getFiles: () => ({
        file: {
          id: "file",
          dataURL: "data:image/png;base64,AQID",
          mimeType: "image/png",
          created: 0,
        },
      }),
    };
    expect(getConnectedImageInputs(api, "generator")).toEqual([
      "data:image/png;base64,AQID",
    ]);
    expect(getConnectedImageInputsWithIds(api, "generator")).toEqual([
      { url: "data:image/png;base64,AQID", connectionId: "edge" },
    ]);
    elements = [
      {
        ...source,
        type: "rectangle",
        fileId: null,
        customData: { ...source.customData, type: "image-generator" },
      },
      generator,
    ];
    expect(() => getConnectedImageInputs(api, "generator")).toThrow(
      "上游组件尚无可用图片",
    );
    elements = [{ ...source, isDeleted: true }, generator];
    expect(getConnectedImageInputs(api, "generator")).toEqual([]);
  });

  it("preserves generator identity, current geometry, and edges when media replaces it", () => {
    const edge = {
      id: "edge",
      fromElementId: "generator",
      toElementId: "next",
      dataType: "image",
    };
    const generator: ExcalidrawElement = {
      id: "generator",
      type: "rectangle",
      x: 70,
      y: 80,
      width: 90,
      height: 100,
      angle: Math.PI,
      version: 4,
      customData: { type: "image-generator", connections: [edge] },
    };
    const media = createExcalidrawImageElement({
      fileId: "new",
      x: 0,
      y: 0,
      width: 200,
      height: 200,
    });
    const updateScene = vi.fn();
    replaceGeneratorWithMedia(
      { getSceneElements: () => [generator], updateScene },
      "generator",
      media,
    );
    expect(updateScene).toHaveBeenCalledWith({
      captureUpdate: "IMMEDIATELY",
      elements: [
        expect.objectContaining({
          id: "generator",
          type: "image",
          x: 70,
          y: 80,
          width: 90,
          height: 100,
          angle: Math.PI,
          version: 5,
          customData: expect.objectContaining({ connections: [edge] }),
        }),
      ],
    });
    expect(
      updateScene.mock.calls[0]?.[0].elements[0].customData.type,
    ).toBeUndefined();
    updateScene.mockClear();
    replaceGeneratorWithMedia(
      {
        getSceneElements: () => [{ ...generator, isDeleted: true }],
        updateScene,
      },
      "generator",
      media,
    );
    expect(updateScene).not.toHaveBeenCalled();
  });
});
