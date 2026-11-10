import "@testing-library/jest-dom/vitest";

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createExcalidrawImageElement: vi.fn(() => ({
    id: "new-image",
    type: "image",
    customData: {},
  })),
  fetchAsDataURL: vi.fn(),
  fetchImageModels: vi.fn(),
  fetchVideoModels: vi.fn(),
  generateImageDirect: vi.fn(),
  generateVideoDirect: vi.fn(),
  getAssetUrl: vi.fn(),
  uploadFile: vi.fn(),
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
  uploadFile,
  handleGenerationError,
  resizeImageGeneratorElement,
  resizeVideoGeneratorElement,
  updateImageGeneratorElement,
  updateVideoGeneratorElement,
} = mocks;

vi.mock("@excalidraw/excalidraw", () => ({
  convertToExcalidrawElements: (elements: unknown[]) => elements,
}));
vi.mock("../src/lib/server-api", () => ({
  fetchImageModels: mocks.fetchImageModels,
  fetchVideoModels: mocks.fetchVideoModels,
  generateImageDirect: mocks.generateImageDirect,
  generateVideoDirect: mocks.generateVideoDirect,
  getAssetUrl: mocks.getAssetUrl,
  uploadFile: mocks.uploadFile,
}));
vi.mock("../src/lib/canvas-image-generator", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../src/lib/canvas-image-generator")
  >()),
  resizeImageGeneratorElement: mocks.resizeImageGeneratorElement,
  updateImageGeneratorElement: mocks.updateImageGeneratorElement,
}));
vi.mock("../src/lib/canvas-video-generator", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../src/lib/canvas-video-generator")
  >()),
  resizeVideoGeneratorElement: mocks.resizeVideoGeneratorElement,
  updateVideoGeneratorElement: mocks.updateVideoGeneratorElement,
}));
vi.mock("../src/lib/canvas-elements", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/canvas-elements")>()),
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

import { CanvasToolMenu } from "../src/components/canvas-tool-menu";
import { ImageGeneratorPanel } from "../src/components/canvas/image-generator-panel";
import { useGeneratorPanel } from "../src/hooks/use-generator-panel";
import {
  createGeneratorId,
  useImageGeneratorPanel,
} from "../src/hooks/use-image-generator-panel";
import {
  supportedResolutions,
  useVideoGeneratorPanel,
} from "../src/hooks/use-video-generator-panel";
import type { ImageGeneratorData } from "../src/lib/canvas-image-generator";
import type {
  ExcalidrawApi,
  ExcalidrawElement,
} from "../src/lib/excalidraw-types";

const imageData = {
  aspectRatio: "1:1",
  model: "missing-model",
  prompt: "draw a sun",
  quality: "hd" as const,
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
      () =>
        [
          { id: "generator", type: "rectangle", customData: imageData },
        ] as never,
    ),
    onChange: vi.fn(() => vi.fn()),
    scrollToContent: vi.fn(),
    setActiveTool: vi.fn(),
    updateScene: vi.fn(),
  };
}

describe("generator hooks", () => {
  it("uses ZHENZHEN settings, restores old parameters and sends the selected model quality", async () => {
    const user = userEvent.setup();
    const model = "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst";
    fetchImageModels.mockResolvedValue({
      models: [
        {
          id: model,
          model: "zhenzhen-image-g-v2.6-sunburst",
          displayName: "Sunburst",
          provider: "ZHENZHEN/z-image",
          supportsOutputFormat: true,
          supportsGifAnimation: true,
          optionsProvider: "zhenzhen",
        },
      ],
    });
    render(
      <ImageGeneratorPanel
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        data={{
          ...imageData,
          model,
          providerOptions: {
            openai: { complexity: "medium", background: "opaque" },
          },
        }}
        elementBounds={{ x: 0, y: 0, width: 200, height: 200 }}
        elementId="generator"
        excalidrawApi={api()}
        onClose={vi.fn()}
      />,
    );
    await screen.findByText("Sunburst");
    await user.click(screen.getByRole("button", { name: "图像设置" }));
    const dialog = screen.getByRole("dialog", { name: "图像设置" });
    const quality = within(dialog).getByRole("group", { name: "质量" });
    expect(within(quality).getAllByRole("button")).toHaveLength(6);
    await user.click(within(quality).getByRole("button", { name: "最高" }));
    const complexity = within(dialog).getByRole("group", { name: "复杂度" });
    expect(
      within(complexity)
        .getByRole("button", { name: "中" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await user.click(within(complexity).getByRole("button", { name: "低" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "生成图片" }));
    await waitFor(() => expect(generateImageDirect).toHaveBeenCalled());
    const sent = generateImageDirect.mock.calls[0]?.[2];
    expect(sent).toMatchObject({
      model,
      providerOptions: {
        zhenzhen: { quality: "max", complexity: "low", background: "opaque" },
      },
    });
    expect(sent?.providerOptions).not.toHaveProperty("openai");
  });

  it("keeps ZHENZHEN native size editable and clears it when choosing a ratio", async () => {
    const user = userEvent.setup();
    const model = "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst";
    fetchImageModels.mockResolvedValue({
      models: [
        {
          id: model,
          model: "zhenzhen-image-g-v2.6-sunburst",
          displayName: "Sunburst",
          provider: "ZHENZHEN/z-image",
          optionsProvider: "zhenzhen",
          supportsOutputFormat: true,
        },
      ],
    });
    render(
      <ImageGeneratorPanel
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        data={{ ...imageData, model }}
        elementBounds={{ x: 0, y: 0, width: 200, height: 200 }}
        elementId="generator"
        excalidrawApi={api()}
        onClose={vi.fn()}
      />,
    );
    await screen.findByText("Sunburst");
    await user.click(screen.getByRole("button", { name: "图像设置" }));
    const size = screen.getByRole("textbox", { name: "ZHENZHEN 指定尺寸" });
    await user.type(size, "1600x1200");
    expect(screen.getByRole("textbox", { name: "宽度" })).toHaveValue("1600");
    expect(screen.getByRole("textbox", { name: "高度" })).toHaveValue("1200");
    await user.click(screen.getByRole("button", { name: "5:4" }));
    expect(size).toHaveValue("");
  });
  it.each([false, true])(
    "shows standard image formats with GIF support=%s",
    async (supportsGifAnimation) => {
      const user = userEvent.setup();
      fetchImageModels.mockResolvedValue({
        models: [
          {
            id: "gpt-image",
            displayName: "GPT Image",
            provider: "relay",
            supportsOutputFormat: true,
            supportsGifAnimation,
            optionsProvider: "openai",
            model: supportsGifAnimation
              ? "gpt-image-2.6-flare"
              : "gpt-image-1.5",
          },
        ],
      });
      render(
        <ImageGeneratorPanel
          accessToken="token"
          projectId="project"
          canvasId="canvas"
          canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
          data={{ ...imageData, model: "gpt-image", resolution: "1k" }}
          elementBounds={{ x: 0, y: 0, width: 200, height: 200 }}
          elementId="generator"
          excalidrawApi={api()}
          onClose={vi.fn()}
        />,
      );
      await screen.findByText("GPT Image");
      await user.click(screen.getByRole("button", { name: "图像设置" }));
      const dialog = screen.getByRole("dialog", { name: "图像设置" });
      for (const name of ["PNG", "JPEG", "WebP"]) {
        expect(within(dialog).getByRole("button", { name })).toBeVisible();
      }
      expect(!!within(dialog).queryByRole("button", { name: "GIF" })).toBe(
        supportsGifAnimation,
      );
      expect(!!within(dialog).queryByRole("group", { name: "复杂度" })).toBe(
        supportsGifAnimation,
      );
      await user.click(within(dialog).getByRole("button", { name: "透明" }));
      await user.click(within(dialog).getByRole("button", { name: "JPEG" }));
      expect(
        within(dialog).queryByRole("slider", { name: "GIF 帧数" }),
      ).toBeNull();
      expect(
        within(within(dialog).getByRole("group", { name: "背景" })).getByRole(
          "button",
          { name: "自动" },
        ),
      ).toHaveAttribute("aria-pressed", "true");
      fireEvent.change(
        within(dialog).getByRole("slider", { name: "输出压缩" }),
        { target: { value: "0" } },
      );
      await user.keyboard("{Escape}");
      await user.click(screen.getByRole("button", { name: "生成图片" }));
      await waitFor(() => expect(generateImageDirect).toHaveBeenCalled());
      const sent = generateImageDirect.mock.calls[0]?.[2];
      expect(sent).toMatchObject({
        outputFormat: "jpg",
        providerOptions: { openai: { outputCompression: 0 } },
      });
      expect(sent).not.toHaveProperty("background");
      expect(sent?.providerOptions?.openai ?? {}).not.toHaveProperty(
        "complexity",
      );
      expect(sent?.providerOptions?.openai ?? {}).not.toHaveProperty(
        "frameCount",
      );
    },
  );

  it("shows GIF controls for image 2.6 aliases and preserves their request parameters", async () => {
    const user = userEvent.setup();
    const model = "relay/image:zhenzhen-image-g-v2.6-lowprice";
    fetchImageModels.mockResolvedValue({
      models: [
        {
          id: model,
          model: "zhenzhen-image-g-v2.6-lowprice",
          displayName: "Lowprice",
          provider: "relay/image",
          supportsOutputFormat: true,
          supportsGifAnimation: true,
          optionsProvider: "openai",
        },
      ],
    });
    render(
      <ImageGeneratorPanel
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        data={{ ...imageData, model, resolution: "auto" }}
        elementBounds={{ x: 0, y: 0, width: 200, height: 200 }}
        elementId="generator"
        excalidrawApi={api()}
        onClose={vi.fn()}
      />,
    );
    await screen.findByText("Lowprice");
    await user.click(screen.getByRole("button", { name: "图像设置" }));
    const dialog = screen.getByRole("dialog", { name: "图像设置" });
    await user.click(within(dialog).getByRole("button", { name: "GIF" }));
    fireEvent.change(within(dialog).getByRole("slider", { name: "GIF 帧数" }), {
      target: { value: "6" },
    });
    fireEvent.change(
      within(dialog).getByRole("slider", { name: "GIF 每帧时长" }),
      {
        target: { value: "400" },
      },
    );
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "生成图片" }));
    await waitFor(() => expect(generateImageDirect).toHaveBeenCalled());
    expect(generateImageDirect.mock.calls[0]?.[2]).toMatchObject({
      model,
      outputFormat: "gif",
      providerOptions: { openai: { frameCount: 6, frameDurationMs: 400 } },
    });
  });

  it.each(["older-image", "gemini-image"])(
    "clears unsupported GIF settings when switching to %s",
    async (nextModel) => {
      fetchImageModels.mockResolvedValue({
        models: [
          {
            id: "gif-image",
            supportsOutputFormat: true,
            supportsGifAnimation: true,
            optionsProvider: "openai",
            model: "gpt-image-2.6-flare",
          },
          {
            id: "older-image",
            supportsOutputFormat: true,
            optionsProvider: "openai",
            model: "gpt-image-1.5",
          },
          { id: "gemini-image" },
        ],
      });
      const { result } = renderHook(() =>
        useImageGeneratorPanel({
          elementId: "generator",
          elementBounds: { x: 0, y: 0, width: 200, height: 200 },
          data: {
            ...imageData,
            model: "gif-image",
            outputFormat: "gif",
            providerOptions: {
              openai: {
                frameCount: 6,
                frameDurationMs: 150,
                complexity: "low",
              },
            },
          },
          excalidrawApi: api(),
          accessToken: "token",
          canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
          onClose: vi.fn(),
        }),
      );
      await waitFor(() =>
        expect(result.current.currentModel?.id).toBe("gif-image"),
      );
      act(() => result.current.handleModelChange(nextModel));
      await act(async () => result.current.handleGenerate());
      const sent = generateImageDirect.mock.calls[0]?.[2];
      expect(sent).toMatchObject({ model: nextModel });
      if (nextModel === "older-image")
        expect(sent).toHaveProperty("outputFormat", "png");
      else expect(sent).not.toHaveProperty("outputFormat");
      expect(sent?.providerOptions?.openai ?? {}).not.toHaveProperty(
        "frameCount",
      );
      expect(sent).not.toHaveProperty("frameDurationMs");
      expect(sent?.providerOptions?.openai ?? {}).not.toHaveProperty(
        "complexity",
      );
    },
  );

  it("opens compact image settings and keeps preset dimensions, quality and requests in sync", async () => {
    const user = userEvent.setup();
    const excalidrawApi = api();
    render(
      <ImageGeneratorPanel
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        data={imageData}
        elementBounds={{ x: 0, y: 0, width: 200, height: 200 }}
        elementId="generator"
        excalidrawApi={excalidrawApi}
        onClose={vi.fn()}
      />,
    );
    await waitFor(() => expect(fetchImageModels).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "选择图像模型" }));
    expect(
      await screen.findByRole("menuitem", { name: "Image" }),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    const settings = screen.getByRole("button", { name: "图像设置" });
    expect(settings).toHaveTextContent("高 · 1:1 · 2K");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/1张/)).toBeNull();
    await user.click(settings);
    const dialog = screen.getByRole("dialog", { name: "图像设置" });
    expect(within(dialog).getByRole("button", { name: "高" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(dialog).getByRole("textbox", { name: "宽度" })).toHaveValue(
      "2048",
    );
    await user.click(within(dialog).getByRole("button", { name: "低" }));
    await user.click(within(dialog).getByRole("button", { name: "16:9(4k)" }));
    expect(within(dialog).getByRole("textbox", { name: "宽度" })).toHaveValue(
      "3840",
    );
    expect(within(dialog).getByRole("textbox", { name: "高度" })).toHaveValue(
      "2160",
    );
    expect(
      within(dialog).getByRole("button", { name: "16:9(4k)" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(updateImageGeneratorElement).toHaveBeenLastCalledWith(
      excalidrawApi,
      "generator",
      expect.objectContaining({
        ratio: "wide",
        resolution: "4k",
        quality: "low",
      }),
    );
    expect(resizeImageGeneratorElement).toHaveBeenLastCalledWith(
      excalidrawApi,
      "generator",
      "16:9",
    );
    expect(settings).toHaveTextContent("低 · 16:9 · 4K");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(settings).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "生成图片" }));
    expect(generateImageDirect).toHaveBeenCalledWith(
      "token",
      "draw a sun",
      expect.objectContaining({
        ratio: "wide",
        resolution: "4k",
        quality: "low",
      }),
    );
  });

  it("shows automatic dimensions and validates custom ratios inside settings", async () => {
    const user = userEvent.setup();
    render(
      <ImageGeneratorPanel
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        data={{ ...imageData, quality: "auto" }}
        elementBounds={{ x: 0, y: 0, width: 200, height: 200 }}
        elementId="generator"
        excalidrawApi={api()}
        onClose={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "图像设置" }));
    await user.click(screen.getByRole("button", { name: "auto" }));
    expect(screen.getByRole("textbox", { name: "宽度" })).toHaveValue("auto");
    expect(screen.getByRole("textbox", { name: "高度" })).toHaveValue("auto");
    expect(screen.getByRole("button", { name: "自动" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "3:2" }));
    expect(screen.getByRole("textbox", { name: "宽度" })).toHaveValue("1536");
    expect(screen.getByRole("textbox", { name: "高度" })).toHaveValue("1024");
    await user.click(screen.getByText("自定义比例"));
    const custom = screen.getByRole("textbox", { name: "自定义宽高比" });
    fireEvent.change(custom, { target: { value: "1:0" } });
    expect(custom).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "生成图片" })).toBeDisabled();
    fireEvent.change(custom, { target: { value: "21:9" } });
    expect(custom).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByRole("button", { name: "生成图片" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "图像设置" })).toHaveTextContent(
      "自动 · 21:9 · 1K",
    );
    await user.click(screen.getByPlaceholderText("今天我们要创作什么"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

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
    getAssetUrl.mockImplementation(async (_token, assetId) => ({
      url: `https://cdn.example/${assetId}`,
    }));
    uploadFile.mockImplementation(async (_token, file) => ({
      asset: { id: file.name },
      url: `https://cdn.example/${file.name}`,
    }));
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
    const incoming = {
      id: "in",
      fromElementId: "source",
      toElementId: "generator",
      dataType: "image",
    };
    const outgoing = {
      id: "out",
      fromElementId: "generator",
      toElementId: "next",
      dataType: "image",
    };
    vi.mocked(excalidrawApi.getSceneElements).mockReturnValue([
      {
        id: "source",
        type: "image",
        fileId: "ref",
        customData: { connections: [incoming] },
      },
      {
        id: "generator",
        type: "rectangle",
        customData: { ...imageData, connections: [outgoing] },
      },
      { id: "next", type: "image" },
    ] as never);
    vi.mocked(excalidrawApi.getFiles).mockReturnValue({
      ref: {
        id: "ref",
        dataURL: "data:image/png;base64,AQID",
        mimeType: "image/png",
        created: 0,
      },
    });

    const onClose = vi.fn();
    const { result } = renderHook(() =>
      useImageGeneratorPanel({
        accessToken: "token",
        canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
        data: imageData,
        elementBounds: { height: 200, width: 200, x: 0, y: 0 },
        elementId: "generator",
        excalidrawApi,
        additionalInputImages: ["data:image/png;base64,MANUAL"],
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
      result.current.handleAspectRatioChange("wide");
      result.current.handleQualityChange("low");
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
      expect.objectContaining({ ratio: "wide" }),
    );
    expect(updateImageGeneratorElement).toHaveBeenCalledWith(
      excalidrawApi,
      "generator",
      expect.objectContaining({ quality: "low" }),
    );

    await act(async () => {
      await result.current.handleGenerate();
    });
    expect(generateImageDirect).toHaveBeenCalledWith("token", "draw a sun", {
      apiVersion: "v2",
      ratio: "wide",
      resolution: "2k",
      customRatio: "1:1",
      connectionId: "connection-1",
      model: "image-model",
      quality: "low",
      signal: expect.any(AbortSignal),
      inputImages: [
        "data:image/png;base64,MANUAL",
        "data:image/png;base64,AQID",
      ],
    });
    expect(
      vi.mocked(excalidrawApi.updateScene).mock.calls[0]?.[0].elements?.[1],
    ).toMatchObject({
      id: "generator",
      type: "image",
      customData: { connections: [outgoing] },
    });
    expect(excalidrawApi.addFiles).toHaveBeenCalledOnce();
    expect(excalidrawApi.updateScene).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("chooses reference sources, keeps local multi-upload, and restores keyboard focus", async () => {
    const user = userEvent.setup();
    const onSelectFromCanvas = vi.fn();
    const props = {
      accessToken: "token",
      projectId: "project",
      canvasId: "canvas",
      canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
      data: imageData,
      elementBounds: { height: 200, width: 200, x: 0, y: 0 },
      elementId: "generator",
      excalidrawApi: api(),
      onClose: vi.fn(),
      onSelectFromCanvas,
    };
    const view = render(<ImageGeneratorPanel {...props} />);
    const addReference = screen.getByRole("button", { name: "上传图片" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("button", { name: "从画布选取" })).toBeNull();
    await user.click(addReference);
    expect(await screen.findByRole("menuitem", { name: "上传" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "画布选择" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(addReference).toHaveFocus();
    await user.click(addReference);
    await user.click(await screen.findByRole("menuitem", { name: "画布选择" }));
    expect(onSelectFromCanvas).toHaveBeenCalledExactlyOnceWith("generator");
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(<ImageGeneratorPanel {...props} canvasPickerActive />);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    view.rerender(
      <ImageGeneratorPanel {...props} canvasPickerActive={false} />,
    );
    expect(addReference).toHaveFocus();

    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Missing reference image input");
    const click = vi.spyOn(input, "click").mockImplementation(() => {});
    await user.click(addReference);
    expect(click).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("menuitem", { name: "上传" }));
    expect(click).toHaveBeenCalledOnce();
    fireEvent.change(input, {
      target: {
        files: [
          new File(["first"], "first.png", { type: "image/png" }),
          new File(["second"], "second.png", { type: "image/png" }),
        ],
      },
    });
    await waitFor(() => expect(screen.getAllByAltText("ref")).toHaveLength(2));
    expect(screen.getAllByRole("button", { name: "删除参考图" })).toHaveLength(
      2,
    );
    click.mockRestore();
  });

  it("isolates simultaneous image panels and cleans up their portals in Strict Mode", async () => {
    fetchImageModels.mockReturnValue(new Promise(() => {}));
    const excalidrawApi = api();
    const first = { id: "first", data: imageData };
    const second = {
      id: "second",
      data: { ...imageData, prompt: "draw a moon", aspectRatio: "16:9" },
    };
    const others = ["third", "fourth", "fifth"].map((id) => ({
      id,
      data: { ...imageData, prompt: `draw ${id}` },
    }));
    vi.mocked(excalidrawApi.getSceneElements).mockReturnValue(
      [first, second, ...others].map(({ id, data }) => ({
        id,
        type: "rectangle",
        customData: data,
      })) as never,
    );
    const panels = (items: Array<typeof first>) => (
      <StrictMode>
        {items.map(({ id, data }) => (
          <ImageGeneratorPanel
            key={id}
            accessToken="token"
            projectId="project"
            canvasId="canvas"
            canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
            data={data}
            elementBounds={{ height: 200, width: 200, x: 0, y: 0 }}
            elementId={id}
            excalidrawApi={excalidrawApi}
            onClose={vi.fn()}
          />
        ))}
      </StrictMode>
    );
    const view = render(panels([first, second, ...others]));
    const firstPortal = document.querySelector<HTMLElement>(
      '[data-panel-type="image-generator"][data-element-id="first"]',
    );
    const secondPortal = document.querySelector<HTMLElement>(
      '[data-panel-type="image-generator"][data-element-id="second"]',
    );
    if (!firstPortal || !secondPortal) throw new Error("missing panel portal");
    expect(
      document.querySelectorAll('[data-panel-type="image-generator"]'),
    ).toHaveLength(5);
    expect(within(firstPortal).getByRole("textbox")).toHaveValue("draw a sun");
    expect(within(secondPortal).getByRole("textbox")).toHaveValue(
      "draw a moon",
    );
    fireEvent.change(within(firstPortal).getByRole("textbox"), {
      target: { value: "edited sun" },
    });
    const fileInput = firstPortal.querySelector('input[type="file"]');
    if (!fileInput) throw new Error("missing reference image input");
    fireEvent.change(fileInput, {
      target: {
        files: [new File(["manual"], "manual.png", { type: "image/png" })],
      },
    });
    await waitFor(() =>
      expect(within(firstPortal).getAllByAltText("ref")).toHaveLength(1),
    );
    expect(within(secondPortal).queryAllByAltText("ref")).toHaveLength(0);
    expect(within(secondPortal).getByRole("textbox")).toHaveValue(
      "draw a moon",
    );
    expect(
      within(secondPortal).getByRole("button", { name: "图像设置" }),
    ).toHaveTextContent("高 · 16:9 · 2K");
    for (const { id, data } of others) {
      const portal = document.querySelector<HTMLElement>(
        `[data-panel-type="image-generator"][data-element-id="${id}"]`,
      );
      if (!portal) throw new Error(`missing panel portal: ${id}`);
      expect(within(portal).getByRole("textbox")).toHaveValue(data.prompt);
      expect(within(portal).queryAllByAltText("ref")).toHaveLength(0);
    }

    view.rerender(panels([second, ...others]));
    expect(firstPortal).not.toBeInTheDocument();
    expect(secondPortal).toBeInTheDocument();
    expect(
      document.querySelectorAll('[data-panel-type="image-generator"]'),
    ).toHaveLength(4);
    expect(within(secondPortal).getByRole("textbox")).toHaveValue(
      "draw a moon",
    );
    view.unmount();
    expect(
      document.querySelectorAll('[data-panel-type="image-generator"]'),
    ).toHaveLength(0);
  });

  it("uses the selected generator's settings without carrying over prompt, uploads, or dropdowns", async () => {
    const excalidrawApi = api();
    const elements = [
      {
        id: "generator",
        type: "rectangle",
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        customData: imageData,
      },
      {
        id: "second",
        type: "rectangle",
        x: 250,
        y: 0,
        width: 200,
        height: 200,
        customData: {
          ...imageData,
          prompt: "draw a moon",
          quality: "standard",
          aspectRatio: "16:9",
        },
      },
      ...["third", "fourth", "fifth"].map((id) => ({
        id,
        type: "rectangle",
        x: 500,
        y: 0,
        width: 200,
        height: 200,
        customData: {
          ...imageData,
          prompt: `draw ${id}`,
          quality: "standard",
          aspectRatio: "16:9",
        },
      })),
    ];
    let elementsWithFirstDraft = elements;
    vi.mocked(excalidrawApi.getSceneElements).mockReturnValue(
      elements as never,
    );
    const appState = excalidrawApi.getAppState();
    vi.mocked(excalidrawApi.getAppState).mockReturnValue({
      ...appState,
      selectedElementIds: { generator: true },
    });
    const view = render(
      <CanvasToolMenu
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        excalidrawApi={excalidrawApi}
      />,
    );
    await waitFor(() =>
      expect(view.getByRole("textbox")).toHaveValue("draw a sun"),
    );
    fireEvent.change(view.getByRole("textbox"), {
      target: { value: "edited sun" },
    });
    expect(updateImageGeneratorElement).toHaveBeenLastCalledWith(
      excalidrawApi,
      "generator",
      { prompt: "edited sun" },
      "EVENTUALLY",
    );
    elementsWithFirstDraft = elements.map((element) =>
      element.id === "generator"
        ? {
            ...element,
            customData: { ...element.customData, prompt: "edited sun" },
          }
        : element,
    );
    vi.mocked(excalidrawApi.getSceneElements).mockReturnValue(
      elementsWithFirstDraft as never,
    );
    const fileInput = document.querySelector('input[type="file"]');
    if (!fileInput) throw new Error("missing reference image input");
    fireEvent.change(fileInput, {
      target: {
        files: [new File(["manual"], "manual.png", { type: "image/png" })],
      },
    });
    await waitFor(() => expect(view.getAllByAltText("ref")).toHaveLength(1));
    expect(view.getByRole("button", { name: "图像设置" })).toHaveTextContent(
      "高 · 1:1 · 2K",
    );

    const onChange = vi.mocked(excalidrawApi.onChange).mock.calls[0]?.[0];
    if (!onChange) throw new Error("missing scene subscription");
    for (const element of elements.slice(1)) {
      act(() => {
        onChange(elementsWithFirstDraft as never, {
          ...appState,
          selectedElementIds: { [element.id]: true },
        });
      });
      expect(view.getByRole("textbox")).toHaveValue(element.customData.prompt);
      expect(view.queryAllByAltText("ref")).toHaveLength(0);
      expect(view.getByRole("button", { name: "图像设置" })).toHaveTextContent(
        "高 · 16:9 · 1K",
      );
      expect(
        document.querySelector('[data-element-id="generator"]'),
      ).not.toBeInTheDocument();
      expect(
        document.querySelectorAll('[data-panel-type="image-generator"]'),
      ).toHaveLength(1);
      fireEvent.change(view.getByRole("textbox"), {
        target: { value: `edited ${element.id}` },
      });
    }
    act(() => {
      onChange(elementsWithFirstDraft as never, {
        ...appState,
        selectedElementIds: { generator: true },
      });
    });
    expect(view.getByRole("textbox")).toHaveValue("edited sun");
    expect(view.queryAllByAltText("ref")).toHaveLength(0);
    expect(generateImageDirect).not.toHaveBeenCalled();
  });

  it("keeps image requests running after deselection and inserts results without closing another panel", async () => {
    const actual = await vi.importActual<
      typeof import("../src/lib/canvas-image-generator")
    >("../src/lib/canvas-image-generator");
    updateImageGeneratorElement.mockImplementation(
      actual.updateImageGeneratorElement,
    );
    const excalidrawApi = api();
    let elements: readonly ExcalidrawElement[] = ["first", "second"].map(
      (id, index) => ({
        id,
        type: "rectangle",
        x: index * 250,
        y: 0,
        width: 200,
        height: 200,
        customData: {
          ...imageData,
          model: "image-model",
          prompt: `draw ${id}`,
        },
      }),
    );
    let appState = {
      ...excalidrawApi.getAppState(),
      selectedElementIds: { first: true } as Record<string, boolean>,
    };
    const listeners = new Set<Parameters<ExcalidrawApi["onChange"]>[0]>();
    vi.mocked(excalidrawApi.getSceneElements).mockImplementation(
      () => elements,
    );
    vi.mocked(excalidrawApi.getAppState).mockImplementation(() => appState);
    vi.mocked(excalidrawApi.onChange).mockImplementation((listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    });
    vi.mocked(excalidrawApi.updateScene).mockImplementation((scene) => {
      if (scene.elements) elements = scene.elements;
      if (scene.appState) appState = { ...appState, ...scene.appState };
      for (const listener of listeners) listener(elements, appState);
    });
    let resolveFirst!: (value: {
      assetId: string;
      mimeType: string;
      url: string;
    }) => void;
    generateImageDirect.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
    );
    const view = render(
      <CanvasToolMenu
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        excalidrawApi={excalidrawApi}
      />,
    );
    try {
      await waitFor(() =>
        expect(view.getByRole("textbox")).toHaveValue("draw first"),
      );
      fireEvent.keyDown(view.getByRole("textbox"), { key: "Enter" });
      await waitFor(() => expect(generateImageDirect).toHaveBeenCalledOnce());
      const signal = generateImageDirect.mock.lastCall?.[2]
        .signal as AbortSignal;
      act(() =>
        excalidrawApi.updateScene({ appState: { selectedElementIds: {} } }),
      );
      expect(view.queryByRole("textbox")).toBeNull();
      expect(
        view.getByRole("status", { name: "生成状态" }),
      ).toBeInTheDocument();
      expect(signal.aborted).toBe(false);
      act(() =>
        excalidrawApi.updateScene({
          appState: { selectedElementIds: { first: true } },
        }),
      );
      expect(view.getByRole("textbox")).toBeDisabled();
      fireEvent.keyDown(view.getByRole("textbox"), { key: "Enter" });
      expect(generateImageDirect).toHaveBeenCalledOnce();
      act(() =>
        excalidrawApi.updateScene({
          appState: { selectedElementIds: { second: true } },
        }),
      );
      expect(view.getByRole("textbox")).toHaveValue("draw second");
      await act(async () => {
        resolveFirst({
          assetId: "asset-1",
          mimeType: "image/png",
          url: "https://cdn.example/image.png",
        });
      });
      await waitFor(() => expect(elements[0]?.type).toBe("image"));
      expect(elements[0]?.id).toBe("first");
      expect(elements[0]?.customData?.status).toBeUndefined();
      expect(excalidrawApi.addFiles).toHaveBeenCalledOnce();
      expect(view.queryByRole("status", { name: "生成状态" })).toBeNull();
      expect(view.getByRole("textbox")).toHaveValue("draw second");
    } finally {
      view.unmount();
      updateImageGeneratorElement.mockReset();
    }
  });

  it("deletes local references, removes connected references by edge, and generates in drag order", async () => {
    const excalidrawApi = api();
    const onDeleteConnection = vi.fn();
    const connection = {
      dataType: "image" as const,
      fromElementId: "source",
      id: "connection",
      toElementId: "generator",
    };
    const secondConnection = {
      ...connection,
      id: "connection-2",
      fromElementId: "source-2",
    };
    vi.mocked(excalidrawApi.getSceneElements).mockReturnValue([
      { id: "source", type: "image", fileId: "ref" },
      { id: "source-2", type: "image", fileId: "ref-2" },
      { id: "generator", type: "rectangle", customData: imageData },
    ] as never);
    vi.mocked(excalidrawApi.getFiles).mockReturnValue({
      ref: {
        id: "ref",
        dataURL: "data:image/png;base64,AQID",
        mimeType: "image/png",
        created: 0,
      },
      "ref-2": {
        id: "ref-2",
        dataURL: "data:image/png;base64,BAUG",
        mimeType: "image/png",
        created: 0,
      },
    });

    const props = {
      accessToken: "token",
      projectId: "project",
      canvasId: "canvas",
      canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
      data: imageData,
      elementBounds: { height: 200, width: 200, x: 0, y: 0 },
      elementId: "generator",
      excalidrawApi,
      connections: [connection, secondConnection],
      onDeleteConnection,
      onClose: vi.fn(),
    };
    const view = render(<ImageGeneratorPanel {...props} />);

    const upload = new File(["manual"], "manual.png", { type: "image/png" });
    const secondUpload = new File(["third"], "third.png", {
      type: "image/png",
    });
    const fileInput =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!fileInput) throw new Error("reference image input was not rendered");
    fireEvent.change(fileInput, {
      target: { files: [upload, secondUpload] },
    });
    await waitFor(() => expect(view.getAllByAltText("ref")).toHaveLength(4));
    expect(view.getAllByLabelText("来自画布连线")).toHaveLength(2);
    const promptAndImages = Array.from(
      view.baseElement.querySelectorAll("img[alt='ref'], textarea"),
    );
    expect(promptAndImages.map((element) => element.tagName)).toEqual([
      "IMG",
      "IMG",
      "IMG",
      "IMG",
      "TEXTAREA",
    ]);
    const deleteButtons = view.getAllByRole("button", {
      name: "删除参考图",
      hidden: true,
    });
    expect(deleteButtons).toHaveLength(4);
    const firstConnectionDelete = deleteButtons.find(
      (button) =>
        button.parentElement?.querySelector("img")?.getAttribute("src") ===
        "data:image/png;base64,AQID",
    );
    if (!firstConnectionDelete)
      throw new Error("Missing connection delete button");
    fireEvent.click(firstConnectionDelete);
    expect(onDeleteConnection).toHaveBeenCalledWith("connection");
    expect(view.getAllByAltText("ref")).toHaveLength(4);

    const localDelete = deleteButtons.find(
      (button) =>
        button.parentElement?.querySelector("img")?.getAttribute("src") ===
        "data:image/png;base64,bWFudWFs",
    );
    if (!localDelete) throw new Error("Missing local reference delete button");
    fireEvent.click(localDelete);
    await waitFor(() => expect(view.getAllByAltText("ref")).toHaveLength(3));
    const tiles = Array.from(
      view.baseElement.querySelectorAll<HTMLImageElement>("img[alt='ref']"),
    ).map((img) => img.parentElement);
    const firstTile = tiles[0];
    const lastTile = tiles[2];
    if (!firstTile || !lastTile) throw new Error("Missing reference tiles");
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: vi.fn(),
    };
    fireEvent.dragStart(lastTile, { dataTransfer });
    fireEvent.dragOver(firstTile, { dataTransfer });
    fireEvent.drop(firstTile, { dataTransfer });
    fireEvent.dragEnd(lastTile, { dataTransfer });
    expect(
      view.getAllByAltText("ref").map((img) => img.getAttribute("src")),
    ).toEqual([
      "data:image/png;base64,dGhpcmQ=",
      "data:image/png;base64,AQID",
      "data:image/png;base64,BAUG",
    ]);
    fireEvent.dragStart(firstTile, { dataTransfer });
    expect(firstTile).toHaveClass("opacity-50");
    fireEvent.dragEnd(firstTile, { dataTransfer });
    expect(firstTile).not.toHaveClass("opacity-50");
    view.rerender(
      <ImageGeneratorPanel {...props} connections={[...props.connections]} />,
    );
    await act(async () => {});
    expect(
      view.getAllByAltText("ref").map((img) => img.getAttribute("src")),
    ).toEqual([
      "data:image/png;base64,dGhpcmQ=",
      "data:image/png;base64,AQID",
      "data:image/png;base64,BAUG",
    ]);
    // Generation resolves the current upstream output, even if its preview is older.
    const currentFiles = excalidrawApi.getFiles();
    if (!currentFiles.ref) throw new Error("Missing upstream image file");
    vi.mocked(excalidrawApi.getFiles).mockReturnValue({
      ...currentFiles,
      ref: { ...currentFiles.ref, dataURL: "data:image/png;base64,TkVX" },
    });
    fireEvent.keyDown(view.getByPlaceholderText("今天我们要创作什么"), {
      key: "Enter",
    });
    await waitFor(() =>
      expect(generateImageDirect).toHaveBeenCalledWith(
        "token",
        "draw a sun",
        expect.objectContaining({
          inputImages: [
            "data:image/png;base64,dGhpcmQ=",
            "data:image/png;base64,TkVX",
            "data:image/png;base64,BAUG",
          ],
        }),
      ),
    );
    view.rerender(<ImageGeneratorPanel {...props} connections={[]} />);
    await waitFor(() => expect(view.queryAllByAltText("ref")).toHaveLength(1));
    const remainingDelete = view.getByRole("button", {
      name: "删除参考图",
      hidden: true,
    });
    fireEvent.click(remainingDelete);
    expect(view.queryAllByAltText("ref")).toHaveLength(0);
    view.rerender(<ImageGeneratorPanel {...props} />);
    await waitFor(() => expect(view.getAllByAltText("ref")).toHaveLength(2));
  });

  it("restores uploaded references and mixed ordering from serialized canvas data", async () => {
    const real = await vi.importActual<
      typeof import("../src/lib/canvas-image-generator")
    >("../src/lib/canvas-image-generator");
    updateImageGeneratorElement.mockImplementation(
      real.updateImageGeneratorElement,
    );
    const excalidrawApi = api();
    let elements = [
      { id: "source", type: "image", fileId: "source-file" },
      { id: "generator", type: "rectangle", customData: imageData },
    ] as unknown as readonly ExcalidrawElement[];
    vi.mocked(excalidrawApi.getSceneElements).mockImplementation(
      () => elements,
    );
    vi.mocked(excalidrawApi.updateScene).mockImplementation((scene) => {
      if (scene.elements) elements = scene.elements;
    });
    vi.mocked(excalidrawApi.getFiles).mockReturnValue({
      "source-file": {
        id: "source-file",
        created: 0,
        mimeType: "image/png",
        dataURL: "data:image/png;base64,AQID",
      },
    });
    const props = {
      accessToken: "token",
      projectId: "project",
      canvasId: "canvas",
      canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
      data: imageData,
      elementBounds: { height: 200, width: 200, x: 0, y: 0 },
      elementId: "generator",
      excalidrawApi,
      onClose: vi.fn(),
      connections: [
        {
          id: "edge",
          fromElementId: "source",
          toElementId: "generator",
          dataType: "image" as const,
        },
      ],
    };
    let view = render(<ImageGeneratorPanel {...props} />);
    try {
      const fileInput = document.querySelector('input[type="file"]');
      if (!fileInput) throw new Error("Missing reference input");
      fireEvent.change(fileInput, {
        target: {
          files: [
            new File(["first"], "first.png", { type: "image/png" }),
            new File(["second"], "second.png", { type: "image/png" }),
          ],
        },
      });
      await waitFor(() => expect(view.getAllByAltText("ref")).toHaveLength(3));
      expect(uploadFile).toHaveBeenCalledWith(
        "token",
        expect.any(File),
        "project",
        "canvas",
      );
      const images = view.getAllByAltText("ref");
      const first = images[0]?.parentElement;
      const last = images[2]?.parentElement;
      if (!first || !last) throw new Error("Missing reference tiles");
      const dataTransfer = { setData: vi.fn() };
      fireEvent.dragStart(last, { dataTransfer });
      fireEvent.drop(first, { dataTransfer });
      fireEvent.dragEnd(last, { dataTransfer });
      const savedData = JSON.parse(
        JSON.stringify(elements[1]?.customData),
      ) as ImageGeneratorData;
      expect(savedData.referenceImages).toEqual([
        { id: "asset:second.png", assetId: "second.png" },
        { id: "connection:edge", connectionId: "edge" },
        { id: "asset:first.png", assetId: "first.png" },
      ]);
      expect(JSON.stringify(savedData)).not.toContain("data:image");
      view.unmount();
      fetchAsDataURL.mockImplementation(async (url: string) =>
        url.endsWith("second.png")
          ? "data:image/png;base64,c2Vjb25k"
          : "data:image/png;base64,Zmlyc3Q=",
      );
      view = render(<ImageGeneratorPanel {...props} data={savedData} />);
      await waitFor(() =>
        expect(
          view.getAllByAltText("ref").map((image) => image.getAttribute("src")),
        ).toEqual([
          "data:image/png;base64,c2Vjb25k",
          "data:image/png;base64,AQID",
          "data:image/png;base64,Zmlyc3Q=",
        ]),
      );
      expect(getAssetUrl).toHaveBeenCalledWith("token", "second.png");
      fireEvent.click(
        view.getAllByRole("button", { name: "删除参考图" })[2] as HTMLElement,
      );
      expect(elements[1]?.customData?.referenceImages).toEqual(
        savedData.referenceImages?.slice(0, 2),
      );
      const currentData = elements[1]?.customData as ImageGeneratorData;
      view.rerender(
        <ImageGeneratorPanel {...props} data={currentData} connections={[]} />,
      );
      expect(elements[1]?.customData?.referenceImages).toEqual([
        { id: "asset:second.png", assetId: "second.png" },
      ]);
      fireEvent.keyDown(view.getByRole("textbox"), { key: "Enter" });
      await waitFor(() =>
        expect(generateImageDirect).toHaveBeenCalledWith(
          "token",
          "draw a sun",
          expect.objectContaining({
            inputImages: ["data:image/png;base64,c2Vjb25k"],
          }),
        ),
      );
    } finally {
      view.unmount();
      updateImageGeneratorElement.mockReset();
    }
  });

  it("keeps edits made while saved reference previews are loading", async () => {
    let finishLoading!: (value: string) => void;
    fetchAsDataURL.mockImplementation((url: string) =>
      url.endsWith("first")
        ? new Promise((resolve) => {
            finishLoading = resolve;
          })
        : Promise.resolve(
            `data:image/png;base64,${url.endsWith("second") ? "Ag==" : "Aw=="}`,
          ),
    );
    const excalidrawApi = api();
    const view = render(
      <ImageGeneratorPanel
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        elementId="generator"
        excalidrawApi={excalidrawApi}
        data={{
          ...imageData,
          referenceImages: ["first", "second", "third"].map((assetId) => ({
            id: assetId,
            assetId,
          })),
        }}
        elementBounds={{ x: 0, y: 0, width: 200, height: 200 }}
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        onClose={vi.fn()}
      />,
    );
    await waitFor(() => expect(finishLoading).toBeDefined());
    const images = view.getAllByAltText("ref");
    const first = images[0]?.parentElement;
    const last = images[2]?.parentElement;
    if (!first || !last) throw new Error("Missing reference tiles");
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(last, { dataTransfer });
    fireEvent.drop(first, { dataTransfer });
    fireEvent.dragEnd(last, { dataTransfer });
    fireEvent.click(
      view.getAllByRole("button", { name: "删除参考图" })[1] as HTMLElement,
    );
    await act(async () => finishLoading("data:image/png;base64,AQ=="));
    expect(
      view.getAllByAltText("ref").map((image) => image.getAttribute("src")),
    ).toEqual(["data:image/png;base64,Aw==", "data:image/png;base64,Ag=="]);
    expect(updateImageGeneratorElement).toHaveBeenLastCalledWith(
      excalidrawApi,
      "generator",
      {
        referenceImages: [
          { id: "third", assetId: "third" },
          { id: "second", assetId: "second" },
        ],
      },
    );
  });

  it("merges a late upload into the latest saved list after closing the panel", async () => {
    let finishUploading!: (value: { asset: { id: string } }) => void;
    uploadFile.mockReturnValueOnce(
      new Promise((resolve) => {
        finishUploading = resolve;
      }),
    );
    const excalidrawApi = api();
    const view = render(
      <ImageGeneratorPanel
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        elementId="generator"
        excalidrawApi={excalidrawApi}
        data={imageData}
        elementBounds={{ x: 0, y: 0, width: 200, height: 200 }}
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        onClose={vi.fn()}
      />,
    );
    const input = document.querySelector('input[type="file"]');
    if (!input) throw new Error("Missing reference input");
    fireEvent.change(input, {
      target: {
        files: [new File(["first"], "first.png", { type: "image/png" })],
      },
    });
    await waitFor(() => expect(uploadFile).toHaveBeenCalledOnce());
    expect(view.getByRole("status")).toHaveTextContent("正在上传参考图");
    view.unmount();
    vi.mocked(excalidrawApi.getSceneElements).mockReturnValue([
      {
        id: "generator",
        type: "rectangle",
        customData: {
          ...imageData,
          referenceImages: [{ id: "second", assetId: "second" }],
        },
      },
    ] as never);
    await act(async () => finishUploading({ asset: { id: "first" } }));
    expect(updateImageGeneratorElement).toHaveBeenLastCalledWith(
      excalidrawApi,
      "generator",
      {
        referenceImages: [
          { id: "second", assetId: "second" },
          { id: "asset:first", assetId: "first" },
        ],
      },
    );
  });

  it("keeps uploads that succeed when another file fails", async () => {
    uploadFile.mockRejectedValueOnce(new Error("upload failed"));
    const excalidrawApi = api();
    const view = render(
      <ImageGeneratorPanel
        accessToken="token"
        projectId="project"
        canvasId="canvas"
        elementId="generator"
        excalidrawApi={excalidrawApi}
        data={imageData}
        elementBounds={{ x: 0, y: 0, width: 200, height: 200 }}
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        onClose={vi.fn()}
      />,
    );
    const input = document.querySelector('input[type="file"]');
    if (!input) throw new Error("Missing reference input");
    fireEvent.change(input, {
      target: {
        files: [
          new File(["first"], "first.png", { type: "image/png" }),
          new File(["second"], "second.png", { type: "image/png" }),
        ],
      },
    });
    await waitFor(() => expect(view.getAllByAltText("ref")).toHaveLength(1));
    expect(view.getByText("部分参考图上传失败，请重试。")).toBeVisible();
    expect(updateImageGeneratorElement).toHaveBeenCalledWith(
      excalidrawApi,
      "generator",
      {
        referenceImages: [{ id: "asset:second.png", assetId: "second.png" }],
      },
    );
  });

  it("does not restore a disconnected reference when its preview finishes loading late", async () => {
    const excalidrawApi = api();
    vi.mocked(excalidrawApi.getSceneElements).mockReturnValue([
      {
        id: "source",
        type: "image",
        customData: { storageUrl: "https://cdn.test/ref.png" },
      },
      { id: "generator", type: "rectangle", customData: imageData },
    ] as never);
    let finishLoading!: (dataUrl: string) => void;
    fetchAsDataURL.mockReturnValueOnce(
      new Promise((resolve) => {
        finishLoading = resolve;
      }),
    );
    const props = {
      accessToken: "token",
      projectId: "project",
      canvasId: "canvas",
      canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
      data: imageData,
      elementBounds: { height: 200, width: 200, x: 0, y: 0 },
      elementId: "generator",
      excalidrawApi,
      onClose: vi.fn(),
    };
    const view = render(
      <ImageGeneratorPanel
        {...props}
        connections={[
          {
            id: "edge",
            fromElementId: "source",
            toElementId: "generator",
            dataType: "image",
          },
        ]}
      />,
    );
    expect(fetchAsDataURL).toHaveBeenCalledWith("https://cdn.test/ref.png");
    view.rerender(<ImageGeneratorPanel {...props} connections={[]} />);
    await act(async () => finishLoading("data:image/png;base64,AQID"));
    expect(view.queryAllByAltText("ref")).toHaveLength(0);
  });

  it.each([false, true])(
    "aborts generation when closing and discards late results (deleted: %s)",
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
      await waitFor(() => expect(generateImageDirect).toHaveBeenCalledOnce());
      const signal = generateImageDirect.mock.lastCall?.[2]
        .signal as AbortSignal;
      unmount();
      expect(signal.aborted).toBe(true);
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
      expect(excalidrawApi.addFiles).not.toHaveBeenCalled();
      expect(excalidrawApi.updateScene).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    "normalizes ZHENZHEN video defaults after loading and respects automatic duration: %s",
    async (automatic) => {
      fetchVideoModels.mockResolvedValue({
        models: [
          {
            id: "z-video",
            displayName: "ZHENZHEN video",
            provider: "ZHENZHEN/z-video",
            limits: {
              allowedDurations: [8],
              defaultDuration: 8,
              allowedResolutions: ["480p"],
              allowedAspectRatios: ["9:16"],
              ...(automatic ? { durationMode: "auto" } : {}),
            },
          },
        ],
      });
      generateVideoDirect.mockRejectedValueOnce(
        new Error("stop after inspecting request"),
      );
      const excalidrawApi = api();
      const { result } = renderHook(() =>
        useVideoGeneratorPanel({
          accessToken: "token",
          canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
          data: videoData,
          elementBounds: { x: 0, y: 0, width: 200, height: 200 },
          elementId: "generator",
          excalidrawApi,
          onClose: vi.fn(),
        }),
      );
      await waitFor(() => expect(result.current.resolution).toBe("480p"));
      expect(result.current.aspectRatio).toBe("9:16");
      expect(result.current.duration).toBe(8);
      await act(async () => {
        await result.current.handleGenerate(null, null);
      });
      expect(generateVideoDirect.mock.calls[0]?.[2]).toMatchObject({
        model: "z-video",
        resolution: "480p",
        aspectRatio: "9:16",
      });
      expect(generateVideoDirect.mock.calls[0]?.[2].duration).toBe(
        automatic ? undefined : 8,
      );
    },
  );

  it("passes connected reference images into video generation and retains its element ID", async () => {
    fetchVideoModels.mockResolvedValue({
      models: [{ id: "video-model", displayName: "Video", provider: "test" }],
    });
    generateVideoDirect.mockResolvedValue({
      url: "https://cdn.example/video.mp4",
      mimeType: "video/mp4",
      durationSeconds: 5,
    });
    const excalidrawApi = api();
    vi.mocked(excalidrawApi.getSceneElements).mockReturnValue([
      {
        id: "source",
        type: "image",
        fileId: "ref",
        customData: {
          connections: [
            {
              id: "edge",
              fromElementId: "source",
              toElementId: "generator",
              dataType: "image",
            },
          ],
        },
      },
      {
        id: "generator",
        type: "rectangle",
        x: 20,
        y: 30,
        width: 100,
        height: 100,
        customData: videoData,
      },
    ] as never);
    vi.mocked(excalidrawApi.getFiles).mockReturnValue({
      ref: {
        id: "ref",
        dataURL: "data:image/png;base64,AQID",
        mimeType: "image/png",
        created: 0,
      },
    });
    const { result } = renderHook(() =>
      useVideoGeneratorPanel({
        accessToken: "token",
        canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
        data: videoData,
        elementBounds: { x: 0, y: 0, width: 200, height: 200 },
        elementId: "generator",
        excalidrawApi,
        onClose: vi.fn(),
      }),
    );
    await waitFor(() => expect(result.current.model).toBe("video-model"));
    await act(async () => {
      await result.current.handleGenerate(null, null);
    });
    expect(generateVideoDirect).toHaveBeenCalledWith(
      "token",
      "make a sunrise",
      expect.objectContaining({
        inputImages: ["data:image/png;base64,AQID"],
        signal: expect.any(AbortSignal),
      }),
    );
    expect(excalidrawApi.updateScene).toHaveBeenCalledWith(
      expect.objectContaining({
        elements: expect.arrayContaining([
          expect.objectContaining({
            id: "generator",
            type: "embeddable",
            x: 20,
            y: 30,
            customData: expect.objectContaining({
              isVideo: true,
              outputPort: { type: "output", dataType: "video" },
            }),
          }),
        ]),
      }),
    );
  });

  it("aborts a pending video request when its panel unmounts", async () => {
    let resolveGeneration!: (result: {
      url: string;
      mimeType: string;
      durationSeconds: number;
    }) => void;
    fetchVideoModels.mockResolvedValueOnce({
      models: [
        {
          id: "video-model",
          displayName: "Video",
          description: "",
          provider: "test",
        },
      ],
    });
    generateVideoDirect.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveGeneration = resolve;
      }),
    );
    const excalidrawApi = api();
    const { result, unmount } = renderHook(() =>
      useVideoGeneratorPanel({
        accessToken: "token",
        canvasScrollZoom: { scrollX: 0, scrollY: 0, zoom: 1 },
        data: { ...videoData, model: "video-model" },
        elementBounds: { height: 200, width: 200, x: 0, y: 0 },
        elementId: "generator",
        excalidrawApi,
        onClose: vi.fn(),
      }),
    );
    await waitFor(() =>
      expect(result.current.currentModel?.id).toBe("video-model"),
    );
    let generation!: Promise<void>;
    act(() => {
      generation = result.current.handleGenerate(null, null);
    });
    await waitFor(() => expect(generateVideoDirect).toHaveBeenCalledOnce());
    const signal = generateVideoDirect.mock.lastCall?.[2].signal as AbortSignal;
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => {
      resolveGeneration({
        url: "https://cdn.example/video.mp4",
        mimeType: "video/mp4",
        durationSeconds: 5,
      });
      await generation;
    });
    expect(excalidrawApi.updateScene).not.toHaveBeenCalled();
  });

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
