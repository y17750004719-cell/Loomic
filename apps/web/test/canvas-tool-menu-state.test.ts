// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
});
