import "@testing-library/jest-dom/vitest";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createExcalidrawImageElement: vi.fn(() => ({ id: "new-image" })),
  fetchAsDataURL: vi.fn(),
  fetchImageModels: vi.fn(),
  fetchVideoModels: vi.fn(),
  generateImageDirect: vi.fn(),
  generateVideoDirect: vi.fn(),
  getAssetUrl: vi.fn(),
  handleGenerationError: vi.fn(() => false),
  resizeImageGeneratorElement: vi.fn(),
  resizeVideoGeneratorElement: vi.fn(),
  updateImageGeneratorElement: vi.fn(),
  updateVideoGeneratorElement: vi.fn(),
}));
const {
  createExcalidrawImageElement,
  fetchAsDataURL,
  fetchImageModels,
  fetchVideoModels,
  generateImageDirect,
  generateVideoDirect,
  getAssetUrl,
  handleGenerationError,
  resizeImageGeneratorElement,
  resizeVideoGeneratorElement,
  updateImageGeneratorElement,
  updateVideoGeneratorElement,
} = mocks;

vi.mock("../src/lib/server-api", () => ({
  fetchImageModels: mocks.fetchImageModels,
  fetchVideoModels: mocks.fetchVideoModels,
  generateImageDirect: mocks.generateImageDirect,
  generateVideoDirect: mocks.generateVideoDirect,
  getAssetUrl: mocks.getAssetUrl,
}));
vi.mock("../src/lib/canvas-image-generator", () => ({
  resizeImageGeneratorElement: mocks.resizeImageGeneratorElement,
  updateImageGeneratorElement: mocks.updateImageGeneratorElement,
}));
vi.mock("../src/lib/canvas-video-generator", () => ({
  resizeVideoGeneratorElement: mocks.resizeVideoGeneratorElement,
  updateVideoGeneratorElement: mocks.updateVideoGeneratorElement,
}));
vi.mock("../src/lib/canvas-elements", () => ({
  createExcalidrawImageElement: mocks.createExcalidrawImageElement,
  fetchAsDataURL: mocks.fetchAsDataURL,
}));
vi.mock("../src/lib/error-message", () => ({
  sanitizeErrorMessage: vi.fn((_error, fallback) => fallback),
}));
vi.mock("../src/hooks/use-generation-error-handler", () => ({
  useGenerationErrorHandler: () => ({
    handleGenerationError: mocks.handleGenerationError,
  }),
}));

import { useGeneratorPanel } from "../src/hooks/use-generator-panel";
import {
  createGeneratorId,
  useImageGeneratorPanel,
} from "../src/hooks/use-image-generator-panel";
import {
  supportedResolutions,
  useVideoGeneratorPanel,
} from "../src/hooks/use-video-generator-panel";
import type { ExcalidrawApi } from "../src/lib/excalidraw-types";

const imageData = {
  aspectRatio: "1:1",
  model: "missing-model",
  prompt: "draw a sun",
  quality: "hd",
  status: "idle" as const,
  type: "image-generator" as const,
};
const videoData = {
  aspectRatio: "16:9",
  duration: 5,
  model: "missing-model",
  prompt: "make a sunrise",
  resolution: "720p",
  status: "idle" as const,
  type: "video-generator" as const,
};

function api(): ExcalidrawApi {
  return {
    addFiles: vi.fn(),
    getAppState: vi.fn(() => ({
      scrollX: 0,
      scrollY: 0,
      width: 1000,
      height: 800,
      zoom: { value: 1 },
      activeTool: { type: "selection" },
    })),
    getFiles: vi.fn(() => ({})),
    getSceneElements: vi.fn(
      () => [{ id: "generator", type: "rectangle" }] as never,
    ),
    onChange: vi.fn(() => vi.fn()),
    scrollToContent: vi.fn(),
    setActiveTool: vi.fn(),
    updateScene: vi.fn(),
  };
}

describe("generator hooks", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  beforeEach(() => {
    fetchImageModels.mockResolvedValue({
      models: [
        {
          connectionId: "connection-1",
          description: "Image model",
          displayName: "Image",
          id: "image-model",
          provider: "test",
        },
      ],
    });
    fetchVideoModels.mockResolvedValue({ models: [] });
    generateImageDirect.mockResolvedValue({
      assetId: "asset-1",
      mimeType: "image/png",
      url: "https://cdn.example/image.png",
    });
    fetchAsDataURL.mockResolvedValue("data:image/png;base64,AA==");
  });

  it("calculates panel coordinates, resizes the textarea, and aborts on unmount", () => {
    const { result, rerender, unmount } = renderHook(
      ({ prompt }) =>
        useGeneratorPanel({
          accessToken: "token",
          canvasScrollZoom: { scrollX: 10, scrollY: 20, zoom: 2 },
          elementBounds: { height: 40, width: 100, x: 5, y: 6 },
          prompt,
        }),
      { initialProps: { prompt: "" } },
    );
    const textarea = document.createElement("textarea");
    Object.defineProperty(textarea, "scrollHeight", {
      configurable: true,
      value: 220,
    });
    result.current.textareaRef.current = textarea;
    rerender({ prompt: "hello" });
    expect(result.current.screenX).toBe(130);
    expect(result.current.screenY).toBe(140);
    expect(textarea.style.height).toBe("140px");
    const abort = vi.fn();
    result.current.abortRef.current = { abort } as never;
    unmount();
    expect(abort).toHaveBeenCalledOnce();
  });

  it("loads image models, updates controls, and completes image generation", async () => {
    const excalidrawApi = api();
    const onClose = vi.fn();
    const { result } = renderHook(() =>
      useImageGeneratorPanel({
        accessToken: "token",
        canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
        data: imageData,
        elementBounds: { height: 200, width: 200, x: 0, y: 0 },
        elementId: "generator",
        excalidrawApi,
        onClose,
      }),
    );

    await waitFor(() => expect(result.current.models).toHaveLength(1));
    expect(result.current.model).toBe("image-model");
    expect(updateImageGeneratorElement).toHaveBeenCalledWith(
      excalidrawApi,
      "generator",
      { model: "image-model" },
    );

    act(() => {
      result.current.handleAspectRatioChange("16:9");
      result.current.handleQualityChange("standard");
      result.current.handleModelChange("image-model");
    });
    expect(resizeImageGeneratorElement).toHaveBeenCalledWith(
      excalidrawApi,
      "generator",
      "16:9",
    );
    expect(updateImageGeneratorElement).toHaveBeenCalledWith(
      excalidrawApi,
      "generator",
      { aspectRatio: "16:9" },
    );
    expect(updateImageGeneratorElement).toHaveBeenCalledWith(
      excalidrawApi,
      "generator",
      { quality: "standard" },
    );

    await act(async () => {
      await result.current.handleGenerate();
    });
    expect(generateImageDirect).toHaveBeenCalledWith("token", "draw a sun", {
      aspectRatio: "16:9",
      connectionId: "connection-1",
      model: "image-model",
      quality: "standard",
    });
    expect(excalidrawApi.addFiles).toHaveBeenCalledOnce();
    expect(excalidrawApi.updateScene).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    "settles generation after closing the panel without restoring deleted elements (deleted: %s)",
    async (deleted) => {
      let resolveGeneration!: (result: {
        assetId: string;
        mimeType: string;
        url: string;
      }) => void;
      generateImageDirect.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveGeneration = resolve;
        }),
      );
      const excalidrawApi = api();
      const onClose = vi.fn();
      const { result, unmount } = renderHook(() =>
        useImageGeneratorPanel({
          accessToken: "token",
          canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
          data: imageData,
          elementBounds: { height: 200, width: 200, x: 0, y: 0 },
          elementId: "generator",
          excalidrawApi,
          onClose,
        }),
      );
      await waitFor(() => expect(result.current.models).toHaveLength(1));
      let generation!: Promise<void>;
      act(() => {
        generation = result.current.handleGenerate();
      });
      unmount();
      if (deleted) {
        vi.mocked(excalidrawApi.getSceneElements).mockReturnValue([
          { id: "generator", type: "rectangle", isDeleted: true } as never,
        ]);
      }
      await act(async () => {
        resolveGeneration({
          assetId: "asset-1",
          mimeType: "image/png",
          url: "https://cdn.example/image.png",
        });
        await generation;
      });
      expect(excalidrawApi.addFiles).toHaveBeenCalledTimes(deleted ? 0 : 1);
      expect(excalidrawApi.updateScene).toHaveBeenCalledTimes(deleted ? 0 : 1);
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  it("records image generation failures and exposes video model policies", async () => {
    generateImageDirect.mockRejectedValueOnce(new Error("provider failed"));
    const imageResult = renderHook(() =>
      useImageGeneratorPanel({
        accessToken: "token",
        canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
        data: imageData,
        elementBounds: { height: 200, width: 200, x: 0, y: 0 },
        elementId: "generator",
        excalidrawApi: api(),
        onClose: vi.fn(),
      }),
    );
    await waitFor(() =>
      expect(imageResult.result.current.models).toHaveLength(1),
    );
    await act(async () => {
      await imageResult.result.current.handleGenerate();
    });
    expect(imageResult.result.current.error).toBe(
      "图片生成失败，请重试或更换模型。",
    );

    expect(supportedResolutions()).toEqual(["720p"]);
    expect(
      supportedResolutions({ limits: { maxResolution: "1080p" } } as never),
    ).toEqual(["720p", "1080p"]);
    expect(
      supportedResolutions({ limits: { maxResolution: "2160p" } } as never),
    ).toEqual(["720p", "1080p", "4k"]);

    const videoResult = renderHook(() =>
      useVideoGeneratorPanel({
        accessToken: "token",
        canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
        data: videoData,
        elementBounds: { height: 200, width: 200, x: 0, y: 0 },
        elementId: "generator",
        excalidrawApi: api(),
        onClose: vi.fn(),
      }),
    );
    await waitFor(() => expect(videoResult.result.current.models).toEqual([]));
    act(() => {
      videoResult.result.current.handleAspectRatioChange("9:16");
      videoResult.result.current.handleDurationChange(8);
      videoResult.result.current.handleResolutionChange("720p");
    });
    expect(resizeVideoGeneratorElement).toHaveBeenCalledWith(
      expect.anything(),
      "generator",
      "9:16",
    );
    expect(updateVideoGeneratorElement).toHaveBeenCalled();
    await act(async () => {
      videoResult.result.current.setPrompt("a flying bird");
    });
    await act(async () => {
      await videoResult.result.current.handleGenerate(null, null);
    });
    expect(videoResult.result.current.error).toContain(
      "尚未配置可用的视频模型",
    );
    expect(generateVideoDirect).not.toHaveBeenCalled();
    expect(createGeneratorId()).toMatch(/^[a-z0-9]{10,20}$/);
  });
});
