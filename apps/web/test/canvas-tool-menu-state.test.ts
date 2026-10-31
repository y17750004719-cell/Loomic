// @vitest-environment jsdom

import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CanvasToolMenu } from "../src/components/canvas-tool-menu";
import { useCanvasToolMenuState } from "../src/hooks/use-canvas-tool-menu-state";
import type {
  ExcalidrawApi,
  ExcalidrawAppState,
  ExcalidrawElement,
} from "../src/lib/excalidraw-types";

describe("useCanvasToolMenuState", () => {
  let elements: ExcalidrawElement[];
  let appState: ExcalidrawAppState;
  let emitChange: (
    nextElements?: readonly ExcalidrawElement[],
    nextState?: ExcalidrawAppState,
  ) => void;
  let api: ExcalidrawApi;

  afterEach(cleanup);

  beforeEach(() => {
    elements = [];
    appState = {
      width: 1000,
      height: 800,
      scrollX: 10,
      scrollY: 20,
      zoom: { value: 2 },
      activeTool: { type: "selection" },
      selectedElementIds: {},
    };
    api = {
      addFiles: vi.fn(),
      getAppState: () => appState,
      getFiles: () => ({}),
      getSceneElements: () => elements,
      updateScene: vi.fn(),
      onChange: (callback) => {
        emitChange = (nextElements = elements, nextState = appState) =>
          callback(nextElements, nextState);
        return () => undefined;
      },
      setActiveTool: vi.fn(),
      scrollToContent: vi.fn(),
    };
  });

  it("tracks selected generators, closes competing panels, and reports screen bounds", () => {
    const { result } = renderHook(() => useCanvasToolMenuState(api));
    const imageGenerator: ExcalidrawElement = {
      id: "image-generator",
      type: "rectangle",
      x: 5,
      y: 6,
      width: 100,
      height: 50,
      customData: {
        type: "image-generator",
        status: "generating",
        prompt: "",
        model: "provider/model",
        aspectRatio: "16:9",
        quality: "hd",
      },
    };

    act(() => {
      emitChange([imageGenerator], {
        ...appState,
        selectedElementIds: { [imageGenerator.id]: true },
      });
    });

    expect(result.current.activeGeneratorId).toBe(imageGenerator.id);
    expect(result.current.generatorBounds).toEqual({
      x: 5,
      y: 6,
      width: 100,
      height: 50,
    });
    expect(result.current.generatingElements).toEqual([
      {
        id: imageGenerator.id,
        screenX: 30,
        screenY: 52,
        screenW: 200,
        screenH: 100,
        angle: 0,
        isImage: true,
        model: "provider/model",
      },
    ]);

    const videoGenerator: ExcalidrawElement = {
      id: "video-generator",
      type: "rectangle",
      x: 20,
      y: 30,
      width: 160,
      height: 90,
      customData: {
        type: "video-generator",
        status: "idle",
        prompt: "",
        model: "provider/video",
        aspectRatio: "16:9",
        duration: 5,
        resolution: "720p",
      },
    };

    act(() => {
      emitChange([imageGenerator, videoGenerator], {
        ...appState,
        selectedElementIds: { [videoGenerator.id]: true },
      });
    });

    expect(result.current.activeVideoGenId).toBe(videoGenerator.id);
    expect(result.current.activeGeneratorId).toBeNull();
  });

  it("keeps one scene subscription across state updates and unsubscribes on unmount", () => {
    const unsubscribe = vi.fn();
    const subscribe = vi.fn(
      (callback: Parameters<ExcalidrawApi["onChange"]>[0]) => {
        emitChange = (nextElements = elements, nextState = appState) =>
          callback(nextElements, nextState);
        return unsubscribe;
      },
    );
    api.onChange = subscribe;
    const { unmount } = renderHook(() => useCanvasToolMenuState(api));

    act(() => emitChange([], { ...appState, scrollX: 15 }));
    act(() => emitChange([], { ...appState, scrollY: 25 }));
    expect(subscribe).toHaveBeenCalledOnce();
    unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it.each(["image", "video"] as const)(
    "opens a new %s panel after the scene commits",
    (kind) => {
      const { result } = renderHook(() => useCanvasToolMenuState(api));
      act(() => {
        if (kind === "image") result.current.handleCreateImageGenerator();
        else result.current.handleCreateVideoGenerator();
      });
      expect(api.updateScene).toHaveBeenCalledTimes(1);
      const scene = vi.mocked(api.updateScene).mock.calls[0]?.[0];
      const element = scene?.elements?.[0];
      if (!scene || !element)
        throw new Error("Generator scene was not created");
      expect(scene.appState?.selectedElementIds).toEqual({
        [element.id]: true,
      });
      act(() => emitChange(scene.elements, { ...appState, ...scene.appState }));
      expect(
        kind === "image"
          ? result.current.generatorData
          : result.current.videoGenData,
      ).toMatchObject({ type: `${kind}-generator` });
      const next = { ...element, id: "next-generator" };
      act(() =>
        emitChange([element, next], {
          ...appState,
          selectedElementIds: { [next.id]: true },
        }),
      );
      expect(
        kind === "image"
          ? result.current.activeGeneratorId
          : result.current.activeVideoGenId,
      ).toBe(next.id);
    },
  );

  it("changes the active Excalidraw tool", () => {
    const { result } = renderHook(() => useCanvasToolMenuState(api));

    act(() => result.current.handleToolChange("rectangle"));

    expect(api.setActiveTool).toHaveBeenCalledWith({ type: "rectangle" });
  });

  it.each(["image", "video"] as const)(
    "opens an already-selected %s generator on mount and survives batched selection changes",
    (kind) => {
      const generator: ExcalidrawElement = {
        id: "selected-generator",
        type: "rectangle",
        x: 20,
        y: 30,
        width: 160,
        height: 90,
        customData: { type: `${kind}-generator`, prompt: "saved prompt" },
      };
      elements = [generator];
      appState = {
        ...appState,
        selectedElementIds: { [generator.id]: true },
      };
      const { result } = renderHook(() => useCanvasToolMenuState(api));
      const panel = () =>
        kind === "image"
          ? result.current.generatorData
          : result.current.videoGenData;
      expect(panel()?.prompt).toBe("saved prompt");
      expect(result.current.canvasScrollZoom).toEqual({
        scrollX: 10,
        scrollY: 20,
        zoom: 2,
      });

      act(() => {
        emitChange(elements, { ...appState, selectedElementIds: {} });
        emitChange();
        emitChange(elements, { ...appState, selectedElementIds: {} });
      });
      expect(panel()).toBeNull();
      act(() => {
        emitChange();
        emitChange(elements, { ...appState, selectedElementIds: {} });
        emitChange();
      });
      expect(panel()?.prompt).toBe("saved prompt");
    },
  );

  it.each(["image", "video"] as const)(
    "keeps the %s generation overlay attached while panning, zooming and transforming",
    (kind) => {
      const { container } = render(
        createElement(CanvasToolMenu, {
          accessToken: "test",
          projectId: "project",
          canvasId: "canvas",
          excalidrawApi: api,
        }),
      );
      const generator: ExcalidrawElement = {
        id: "generating-element",
        type: "rectangle",
        x: 5,
        y: 6,
        width: 100,
        height: 50,
        angle: 0,
        customData: {
          type: `${kind}-generator`,
          status: "generating",
          model: "provider/model",
        },
      };
      act(() => emitChange([generator]));
      const overlay = screen.getByRole("status");
      expect(container.contains(overlay)).toBe(true);
      expect(overlay.classList.contains("absolute")).toBe(true);

      for (const view of [
        { scrollX: -30, scrollY: 5, zoom: { value: 2 } },
        { scrollX: -30, scrollY: 5, zoom: { value: 0.5 } },
        { scrollX: 10, scrollY: 20, zoom: { value: 2 } },
      ]) {
        act(() => emitChange([generator], { ...appState, ...view }));
        expect(overlay.style.left).toBe(
          `${(generator.x + view.scrollX) * view.zoom.value}px`,
        );
        expect(overlay.style.top).toBe(
          `${(generator.y + view.scrollY) * view.zoom.value}px`,
        );
        expect(overlay.style.width).toBe(
          `${generator.width * view.zoom.value}px`,
        );
        expect(overlay.style.height).toBe(
          `${generator.height * view.zoom.value}px`,
        );
      }

      const moved = { ...generator, x: 80, y: 90, width: 160, height: 70 };
      act(() => emitChange([moved]));
      expect(overlay.style.left).toBe("180px");
      expect(overlay.style.top).toBe("220px");
      expect(overlay.style.width).toBe("320px");
      expect(overlay.style.height).toBe("140px");

      act(() => emitChange([{ ...moved, angle: Math.PI / 2 }]));
      expect(overlay.style.transform).toBe(`rotate(${Math.PI / 2}rad)`);
      act(() =>
        emitChange([
          {
            ...moved,
            customData: { ...moved.customData, model: "provider/next-model" },
          },
        ]),
      );
      if (kind === "image") {
        expect(overlay.textContent).toBe("");
        expect(overlay.querySelector(".animate-spin")).toBeTruthy();
        expect(overlay.querySelector(".animate-shimmer-scan")).toBeNull();
      } else {
        expect(overlay.textContent).toContain("Next Model");
      }

      act(() => emitChange([{ ...moved, isDeleted: true }]));
      expect(screen.queryByRole("status")).toBeNull();
      act(() => emitChange([generator]));
      expect(screen.getByRole("status")).toBeTruthy();
      act(() =>
        emitChange([
          {
            ...generator,
            customData: { ...generator.customData, status: "completed" },
          },
        ]),
      );
      expect(screen.queryByRole("status")).toBeNull();
    },
  );
});
