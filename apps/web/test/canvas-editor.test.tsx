// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CanvasEditor } from "../src/components/canvas-editor";
import type {
  ExcalidrawApi,
  ExcalidrawAppState,
  ExcalidrawElement,
  ExcalidrawFile,
} from "../src/lib/excalidraw-types";

const mocks = vi.hoisted(() => ({
  api: null as ExcalidrawApi | null,
  onChange: null as
    | ((
        elements: readonly ExcalidrawElement[],
        state: ExcalidrawAppState,
      ) => void)
    | null,
  save: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@excalidraw/excalidraw/index.css", () => ({}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));
vi.mock("next/dynamic", async () => {
  const { useEffect } = await import("react");
  return {
    default: () =>
      function ExcalidrawMock(props: {
        onChange: typeof mocks.onChange;
        excalidrawAPI: (api: ExcalidrawApi) => void;
      }) {
        mocks.onChange = props.onChange;
        useEffect(() => {
          if (!mocks.api) throw new Error("Excalidraw API is not initialized");
          props.excalidrawAPI(mocks.api);
        }, []);
        return null;
      },
  };
});
vi.mock("../src/lib/canvas-normalize", () => ({
  normalizeCanvasElements: () => ({ changed: false }),
}));
vi.mock("../src/lib/server-api", () => ({
  ApiApplicationError: class extends Error {},
  saveCanvas: mocks.save,
  uploadThumbnail: vi.fn(),
}));
vi.mock("../src/components/canvas-tool-menu", () => ({
  CanvasToolMenu: () => null,
}));
vi.mock("../src/components/canvas/video-canvas-element", () => ({
  VideoCanvasElement: () => null,
}));

describe("canvas selection media bridge", () => {
  let files: Record<string, ExcalidrawFile>;
  let elements: ExcalidrawElement[];
  const state: ExcalidrawAppState = {
    width: 1000,
    height: 800,
    scrollX: 0,
    scrollY: 0,
    zoom: { value: 1 },
    activeTool: { type: "selection" },
    selectedElementIds: { image: true },
  };

  beforeEach(() => {
    vi.useFakeTimers();
    files = {};
    elements = [
      {
        id: "image",
        type: "image",
        fileId: "file",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        customData: { title: "Canvas image" },
      },
    ];
    mocks.api = {
      addFiles: vi.fn(),
      getFiles: () => files,
      getSceneElements: () => elements,
      getAppState: () => state,
      updateScene: vi.fn(),
      onChange: vi.fn(),
      setActiveTool: vi.fn(),
      scrollToContent: vi.fn(),
    };
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function emitChange(
    nextElements: readonly ExcalidrawElement[],
    nextState: ExcalidrawAppState,
  ) {
    const onChange = mocks.onChange;
    if (!onChange) throw new Error("Excalidraw onChange is not initialized");
    act(() => onChange(nextElements, nextState));
  }

  function selectedItem(onSelectionChange: ReturnType<typeof vi.fn>) {
    const item = onSelectionChange.mock.lastCall?.[0][0];
    if (!item) throw new Error("No selected canvas element was published");
    return item;
  }

  it("publishes file recovery and metadata changes with unchanged selection IDs, but ignores dragging", () => {
    const onSelectionChange = vi.fn();
    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{ elements, appState: {}, files: {} }}
        onSelectionChange={onSelectionChange}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(2);
    });
    emitChange(elements, state);
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(selectedItem(onSelectionChange)).not.toHaveProperty("dataUrl");

    files.file = {
      id: "file",
      dataURL: "data:image/webp;base64,AA==",
      mimeType: "image/webp",
      created: 0,
    };
    emitChange(elements, state);
    expect(onSelectionChange).toHaveBeenCalledTimes(2);
    expect(selectedItem(onSelectionChange)).toMatchObject({
      id: "image",
      dataUrl: files.file.dataURL,
      mimeType: "image/webp",
      name: "Canvas image",
    });

    const currentElement = elements[0];
    if (!currentElement)
      throw new Error("Canvas test element is not initialized");
    elements = [{ ...currentElement, x: 200, y: 300 }];
    emitChange(elements, state);
    expect(onSelectionChange).toHaveBeenCalledTimes(2);

    files.file = {
      ...files.file,
      dataURL: "data:image/jpeg;base64,BB==",
      mimeType: "image/jpeg",
    };
    const renamedElement = elements[0];
    if (!renamedElement)
      throw new Error("Canvas test element is not initialized");
    elements = [
      {
        ...renamedElement,
        customData: {
          title: "Renamed image",
          storageUrl: "https://example.test/new-signed.jpg",
        },
      },
    ];
    emitChange(elements, state);
    expect(onSelectionChange).toHaveBeenCalledTimes(3);
    expect(selectedItem(onSelectionChange)).toMatchObject({
      name: "Renamed image",
      mimeType: "image/jpeg",
      dataUrl: files.file.dataURL,
      storageUrl: "https://example.test/new-signed.jpg",
    });

    emitChange(elements, { ...state, selectedElementIds: {} });
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
  });

  it("keeps stored file markers in autosave payloads", () => {
    const storedFile = {
      id: "file",
      dataURL: "oss://project-assets/workspace/canvas/file.png",
      mimeType: "image/png",
      created: 0,
    };
    files.file = {
      ...storedFile,
      dataURL: "data:image/png;base64,large-resolved-image",
    };

    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{ elements, appState: {}, files: { file: storedFile } }}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(2);
    });
    emitChange(elements, state);
    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(mocks.save).toHaveBeenCalledWith(
      "token",
      "canvas",
      expect.objectContaining({
        files: {
          file: expect.objectContaining({ dataURL: storedFile.dataURL }),
        },
      }),
    );
  });
});
