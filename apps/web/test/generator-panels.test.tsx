import "@testing-library/jest-dom/vitest";

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
  within,
} from "@testing-library/react";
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

vi.mock("@excalidraw/excalidraw", () => ({
  convertToExcalidrawElements: (elements: unknown[]) => elements,
}));
vi.mock("../src/lib/server-api", () => ({
  fetchImageModels: mocks.fetchImageModels,
  fetchVideoModels: mocks.fetchVideoModels,
  generateImageDirect: mocks.generateImageDirect,
  generateVideoDirect: mocks.generateVideoDirect,
  getAssetUrl: mocks.getAssetUrl,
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
import type {
  ExcalidrawApi,
  ExcalidrawElement,
} from "../src/lib/excalidraw-types";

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
    const panels = (items: Array<typeof first>) => (
      <StrictMode>
        {items.map(({ id, data }) => (
          <ImageGeneratorPanel
            key={id}
            accessToken="token"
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
      within(secondPortal).getByRole("button", { name: "16:9" }),
    ).toBeVisible();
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
      <CanvasToolMenu accessToken="token" excalidrawApi={excalidrawApi} />,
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
    fireEvent.click(view.getByRole("button", { name: "2K" }));
    expect(view.getAllByRole("button", { name: "2K" })).toHaveLength(2);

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
      expect(view.getByRole("button", { name: "1K" })).toBeVisible();
      expect(view.getByRole("button", { name: "16:9" })).toBeVisible();
      expect(
        view.queryByRole("button", { name: "2K" }),
      ).not.toBeInTheDocument();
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
      <CanvasToolMenu accessToken="token" excalidrawApi={excalidrawApi} />,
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

  it("only allows deleting manual references and keeps connected inputs until disconnected", async () => {
    const excalidrawApi = api();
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

    const view = render(
      <ImageGeneratorPanel
        accessToken="token"
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        data={imageData}
        elementBounds={{ height: 200, width: 200, x: 0, y: 0 }}
        elementId="generator"
        excalidrawApi={excalidrawApi}
        connections={[connection, secondConnection]}
        onClose={vi.fn()}
      />,
    );

    const upload = new File(["manual"], "manual.png", { type: "image/png" });
    const fileInput =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!fileInput) throw new Error("reference image input was not rendered");
    fireEvent.change(fileInput, {
      target: { files: [upload] },
    });
    await waitFor(() => expect(view.getAllByAltText("ref")).toHaveLength(3));
    const promptAndImages = Array.from(
      view.baseElement.querySelectorAll("img[alt='ref'], textarea"),
    );
    expect(promptAndImages.map((element) => element.tagName)).toEqual([
      "IMG",
      "IMG",
      "IMG",
      "TEXTAREA",
    ]);
    const deleteButtons = view.getAllByRole("button", {
      name: "删除参考图",
      hidden: true,
    });
    expect(deleteButtons).toHaveLength(1);
    expect(
      deleteButtons[0]?.parentElement?.querySelector("img"),
    ).toHaveAttribute("src", "data:image/png;base64,bWFudWFs");
    fireEvent.click(deleteButtons[0] as HTMLButtonElement);
    expect(
      view.getAllByAltText("ref").map((img) => img.getAttribute("src")),
    ).toEqual(["data:image/png;base64,AQID", "data:image/png;base64,BAUG"]);
    expect(
      view.queryAllByRole("button", { name: "删除参考图", hidden: true }),
    ).toHaveLength(0);
    fireEvent.keyDown(view.getByPlaceholderText("今天我们要创作什么"), {
      key: "Enter",
    });
    await waitFor(() =>
      expect(generateImageDirect).toHaveBeenCalledWith(
        "token",
        "draw a sun",
        expect.objectContaining({
          inputImages: [
            "data:image/png;base64,AQID",
            "data:image/png;base64,BAUG",
          ],
        }),
      ),
    );
    view.rerender(
      <ImageGeneratorPanel
        accessToken="token"
        canvasScrollZoom={{ scrollX: 0, scrollY: 0, zoom: 1 }}
        data={imageData}
        elementBounds={{ height: 200, width: 200, x: 0, y: 0 }}
        elementId="generator"
        excalidrawApi={excalidrawApi}
        connections={[]}
        onClose={vi.fn()}
      />,
    );
    await waitFor(() => expect(view.queryAllByAltText("ref")).toHaveLength(0));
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
