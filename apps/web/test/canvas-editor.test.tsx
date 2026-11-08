// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CanvasEditor } from "../src/components/canvas-editor";
import type {
  ExcalidrawApi,
  ExcalidrawAppState,
  ExcalidrawElement,
  ExcalidrawFile,
} from "../src/lib/excalidraw-types";

const storedFile = {
  id: "file",
  dataURL: "oss://project-assets/workspace/file.png",
  mimeType: "image/png",
  created: 0,
};

const mocks = vi.hoisted(() => ({
  api: null as ExcalidrawApi | null,
  onChange: null as
    | ((
        elements: readonly ExcalidrawElement[],
        state: ExcalidrawAppState,
      ) => void)
    | null,
  save: vi.fn().mockResolvedValue(undefined),
  upload: vi.fn(),
  listeners: new Set<
    (elements: readonly ExcalidrawElement[], state: ExcalidrawAppState) => void
  >(),
  notifyOnRender: false,
  renderCommits: 0,
  nativeDelete: vi.fn(),
  apiCallback: null as ((api: ExcalidrawApi) => void) | null,
  loadInitialData: false,
  setElements: (_elements: ExcalidrawElement[]) => {},
}));

vi.mock("@excalidraw/excalidraw/index.css", () => ({}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));
vi.mock("next/dynamic", async () => {
  const { useLayoutEffect } = await import("react");
  return {
    default: () =>
      function ExcalidrawMock(props: {
        onChange: typeof mocks.onChange;
        initialData: { elements: ExcalidrawElement[] };
        excalidrawAPI: (api: ExcalidrawApi) => void;
      }) {
        mocks.onChange = props.onChange;
        mocks.apiCallback = props.excalidrawAPI;
        useLayoutEffect(() => {
          if (!mocks.api) throw new Error("Excalidraw API is not initialized");
          if (mocks.loadInitialData)
            mocks.setElements(props.initialData.elements);
          props.excalidrawAPI(mocks.api);
        }, []);
        useLayoutEffect(() => {
          mocks.renderCommits += 1;
          if (!mocks.notifyOnRender || !mocks.api) return;
          const elements = mocks.api.getSceneElements();
          const state = mocks.api.getAppState();
          props.onChange?.(elements, state);
          for (const listener of mocks.listeners) listener(elements, state);
        });
        return (
          <div
            className="excalidraw"
            role="application"
            tabIndex={-1}
            onKeyDown={(event) => {
              if (
                (event.key !== "Delete" && event.key !== "Backspace") ||
                !mocks.api
              )
                return;
              mocks.nativeDelete();
              const selected = mocks.api.getAppState().selectedElementIds ?? {};
              mocks.api.updateScene({
                elements: mocks.api
                  .getSceneElements()
                  .map((element) =>
                    selected[element.id]
                      ? { ...element, isDeleted: true }
                      : element,
                  ),
                appState: { selectedElementIds: {} },
                captureUpdate: "IMMEDIATELY",
              });
            }}
          />
        );
      },
  };
});
vi.mock("../src/lib/canvas-normalize", () => ({
  normalizeCanvasElements: () => ({ changed: false }),
}));
vi.mock("../src/lib/server-api", () => ({
  ApiApplicationError: class extends Error {},
  saveCanvas: mocks.save,
  uploadFile: mocks.upload,
  uploadThumbnail: vi.fn(),
}));
vi.mock("../src/components/canvas-tool-menu", () => ({
  CanvasToolMenu: ({
    onSelectFromCanvas,
    onDeleteConnection,
    connections,
  }: {
    onSelectFromCanvas: (id: string) => void;
    onDeleteConnection?: (id: string) => void;
    connections?: readonly { id: string }[];
  }) => {
    const connectionId = connections?.[0]?.id;
    return (
      <>
        <button type="button" onClick={() => onSelectFromCanvas("generator")}>
          从画布选取
        </button>
        {connectionId && (
          <button
            type="button"
            onClick={() => onDeleteConnection?.(connectionId)}
          >
            删除第一条连线
          </button>
        )}
      </>
    );
  },
}));
vi.mock("../src/components/canvas/video-canvas-element", () => ({
  VideoCanvasElement: () => null,
}));

describe("canvas selection media bridge", () => {
  let files: Record<string, ExcalidrawFile>;
  let elements: ExcalidrawElement[];
  let state: ExcalidrawAppState;
  const initialState: ExcalidrawAppState = {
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
    state = { ...initialState, selectedElementIds: { image: true } };
    mocks.save.mockReset().mockResolvedValue(undefined);
    mocks.upload.mockReset();
    mocks.listeners.clear();
    mocks.notifyOnRender = false;
    mocks.renderCommits = 0;
    mocks.nativeDelete.mockReset();
    mocks.loadInitialData = false;
    mocks.setElements = (next) => {
      elements = next;
    };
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
      updateScene: vi.fn((scene) => {
        if (scene.elements) elements = [...scene.elements];
        if (scene.appState) state = { ...state, ...scene.appState };
        mocks.onChange?.(elements, state);
      }),
      onChange: vi.fn((listener) => {
        mocks.listeners.add(listener);
        return () => {
          mocks.listeners.delete(listener);
        };
      }),
      setActiveTool: vi.fn(),
      scrollToContent: vi.fn(),
    };
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function emitChange(
    nextElements: readonly ExcalidrawElement[],
    nextState: ExcalidrawAppState,
  ) {
    elements = [...nextElements];
    state = nextState;
    const onChange = mocks.onChange;
    if (!onChange) throw new Error("Excalidraw onChange is not initialized");
    act(() => onChange(nextElements, nextState));
  }

  function selectedItem(onSelectionChange: ReturnType<typeof vi.fn>) {
    const item = onSelectionChange.mock.lastCall?.[0][0];
    if (!item) throw new Error("No selected canvas element was published");
    return item;
  }

  it("picks a reference without changing native selection, persists its connection and prevents duplicates", async () => {
    const source = elements[0];
    if (!source) throw new Error("Missing image fixture");
    elements.push({
      ...source,
      id: "generator",
      type: "rectangle",
      x: 300,
      customData: { type: "image-generator" },
    });
    files.file = {
      id: "file",
      dataURL: "data:image/png;base64,AQID",
      mimeType: "image/png",
      created: 0,
    };
    state = { ...state, selectedElementIds: { generator: true } };
    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{ elements, appState: {}, files: { file: storedFile } }}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    fireEvent.click(screen.getByRole("button", { name: "从画布选取" }));
    emitChange(elements, { ...state, selectedElementIds: { image: true } });
    expect(screen.getByText("图片选择模式")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "选择参考图 Canvas image" }),
    );
    expect(state.selectedElementIds).toEqual({ generator: true });
    expect(screen.queryByRole("button", { name: "退出" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /选择连接/ })).toHaveLength(1);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mocks.save.mock.lastCall?.[2].connections).toEqual([
      expect.objectContaining({
        fromElementId: "image",
        toElementId: "generator",
        dataType: "image",
      }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "从画布选取" }));
    expect(
      screen.queryByRole("button", { name: "选择参考图 Canvas image" }),
    ).toBeNull();
    expect(screen.getByText(/没有可连接的图片/)).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "退出" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /选择连接/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "删除第一条连线" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.save.mock.lastCall?.[2].connections).toEqual([]);
    expect(screen.queryByRole("button", { name: /选择连接/ })).toBeNull();
  });

  it("does not connect an unloaded image and cancels when the target is deleted", () => {
    const source = elements[0];
    if (!source) throw new Error("Missing image fixture");
    elements.push({
      ...source,
      id: "generator",
      type: "rectangle",
      x: 300,
      customData: { type: "image-generator" },
    });
    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{ elements, appState: {}, files: { file: storedFile } }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "从画布选取" }));
    fireEvent.click(
      screen.getByRole("button", { name: "选择参考图 Canvas image" }),
    );
    expect(screen.getByRole("alert").textContent).toContain("图片尚未加载完成");
    expect(screen.queryByRole("button", { name: /选择连接/ })).toBeNull();
    emitChange(
      elements.map((element) =>
        element.id === "generator" ? { ...element, isDeleted: true } : element,
      ),
      state,
    );
    expect(screen.queryByRole("button", { name: "退出" })).toBeNull();
    expect(screen.queryByRole("button", { name: /选择连接/ })).toBeNull();
  });

  it("settles when Excalidraw emits unchanged scene state on every render", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.notifyOnRender = true;
    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{ elements, appState: {}, files: { file: storedFile } }}
      />,
    );
    expect(screen.queryByText("出错了")).toBeNull();
    const apiCallback = mocks.apiCallback;
    expect(mocks.apiCallback).toBe(apiCallback);
    const commits = mocks.renderCommits;
    act(() => {
      for (const listener of mocks.listeners) listener(elements, { ...state });
    });
    expect(mocks.renderCommits).toBe(commits);
    expect(log).not.toHaveBeenCalled();
  });

  it("publishes file recovery and metadata changes with unchanged selection IDs, but ignores dragging", () => {
    const onSelectionChange = vi.fn();
    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{ elements, appState: {}, files: { file: storedFile } }}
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

    expect(
      screen.getByRole("button", { name: "Renamed image 输出 image" }),
    ).toBeTruthy();
    emitChange(elements, { ...state, selectedElementIds: {} });
    expect(
      screen.queryByRole("button", { name: "Renamed image 输出 image" }),
    ).toBeNull();
    expect(onSelectionChange).toHaveBeenLastCalledWith([]);
  });

  it("keeps stored file markers in autosave payloads", async () => {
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
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(mocks.save).toHaveBeenCalledWith(
      "token",
      "canvas",
      expect.objectContaining({
        files: {
          file: expect.objectContaining({ dataURL: storedFile.dataURL }),
        },
      }),
      undefined,
    );
  });

  it("references generated assets directly instead of uploading their bytes again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        blob: async () => new Blob(["image"], { type: "image/png" }),
      }),
    );
    const generatedElement = elements[0];
    if (!generatedElement) throw new Error("Missing generated image fixture");
    elements = [
      {
        ...generatedElement,
        customData: { title: "Generated image", assetId: "asset-123" },
      },
    ];
    files.file = {
      id: "file",
      dataURL: "data:image/png;base64,new",
      mimeType: "image/png",
      created: 1,
    };

    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{ elements, appState: {}, files: {} }}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    emitChange(elements, state);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.save).toHaveBeenCalledWith(
      "token",
      "canvas",
      expect.objectContaining({
        files: {
          file: expect.objectContaining({ dataURL: "oss://asset-123" }),
        },
      }),
      undefined,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows save failures and clears the message after a successful retry", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.save.mockRejectedValueOnce(new Error("offline"));
    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{
          elements,
          appState: {},
          files: { file: storedFile },
        }}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.getByRole("alert").textContent).toContain("保存失败");
    emitChange(elements, state);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.queryByRole("alert")).toBeNull();
    log.mockRestore();
  });

  it.each(["unmount", "beforeunload"])(
    "keeps generated asset references when saving on %s before autosave",
    async (trigger) => {
      const view = render(
        <CanvasEditor
          canvasId="canvas"
          projectId="project"
          accessToken="token"
          initialContent={{ elements: [], appState: {}, files: {} }}
        />,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2);
      });
      files.file = {
        id: "file",
        dataURL: "data:image/png;base64,new",
        mimeType: "image/png",
        created: 1,
      };
      elements = elements.map((element) => ({
        ...element,
        customData: { assetId: "asset-123" },
      }));
      emitChange(elements, state);
      await act(async () => {
        if (trigger === "unmount") view.unmount();
        else window.dispatchEvent(new Event("beforeunload"));
      });

      expect(mocks.upload).not.toHaveBeenCalled();
      expect(mocks.save.mock.lastCall?.[2].files.file.dataURL).toBe(
        "oss://asset-123",
      );
      expect(JSON.stringify(mocks.save.mock.lastCall?.[2])).not.toContain(
        "base64",
      );
    },
  );

  it("serializes saves and advances the optimistic version", async () => {
    let resolveFirst!: (value: { version: number }) => void;
    mocks.save
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValue({ version: 6 });
    elements = [
      { id: "shape", type: "rectangle", x: 0, y: 0, width: 10, height: 10 },
    ];
    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialVersion={5}
        initialContent={{ elements, appState: {}, files: {} }}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });

    emitChange(elements, state);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0]?.[3]).toBe(5);

    const shape = elements[0];
    if (!shape) throw new Error("Missing shape fixture");
    elements = [{ ...shape, x: 50 }];
    emitChange(elements, state);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.save).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst({ version: 6 });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(mocks.save.mock.calls[1]?.[2].elements).toEqual(elements);
    expect(mocks.save.mock.calls[1]?.[3]).toBe(6);
  });

  it("saves merged edits with the new version after a background image arrives", async () => {
    const original = {
      id: "shape",
      type: "rectangle",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      version: 1,
    };
    const image = {
      id: "generated",
      type: "rectangle",
      x: 40,
      y: 0,
      width: 10,
      height: 10,
      version: 1,
    };
    elements = [original];
    const onSaved = vi.fn();
    const view = render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialVersion={5}
        initialContent={{ elements: [original], appState: {}, files: {} }}
        onSaved={onSaved}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    const edited = { ...original, x: 50, version: 2 };
    emitChange([edited], state);
    emitChange([edited, image], state);
    view.rerender(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialVersion={6}
        initialContent={{
          elements: [original, image],
          appState: {},
          files: {},
        }}
        onSaved={onSaved}
      />,
    );
    mocks.save.mockResolvedValue({ version: 7 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0]?.[2].elements).toEqual([edited, image]);
    expect(mocks.save.mock.calls[0]?.[3]).toBe(6);
    expect(onSaved).toHaveBeenCalledWith([edited, image], 7);
  });

  it("preserves new image data on unmount before the autosave debounce", async () => {
    const view = render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{ elements: [], appState: {}, files: {} }}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    files.file = {
      id: "file",
      dataURL: "data:image/png;base64,new",
      mimeType: "image/png",
      created: 0,
    };
    emitChange(elements, state);
    view.unmount();
    expect(mocks.save.mock.lastCall?.[2].files.file.dataURL).toBe(
      files.file.dataURL,
    );
  });

  it("never saves an old scene with a version received during file upload", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        blob: async () => new Blob(["image"], { type: "image/png" }),
      }),
    );
    let finishUpload: ((value: unknown) => void) | undefined;
    mocks.upload.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishUpload = resolve;
        }),
    );
    const original = [...elements];
    const view = render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialVersion={5}
        initialContent={{ elements: original, appState: {}, files: {} }}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    files.file = {
      id: "file",
      dataURL: "data:image/png;base64,new",
      mimeType: "image/png",
      created: 0,
    };
    emitChange(elements, state);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    const added = {
      id: "background",
      type: "rectangle",
      x: 40,
      y: 0,
      width: 10,
      height: 10,
    };
    const merged = [...original, added];
    emitChange(merged, state);
    view.rerender(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialVersion={6}
        initialContent={{ elements: original, appState: {}, files: {} }}
      />,
    );
    mocks.save.mockResolvedValue({ version: 7 });
    await act(async () => {
      if (!finishUpload) throw new Error("Upload did not start");
      finishUpload({
        asset: { bucket: "project-assets", objectPath: "workspace/upload.png" },
      });
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0]?.[2].elements).toEqual(merged);
    expect(mocks.save.mock.calls[0]?.[3]).toBe(6);
  });

  it("blocks incomplete autosaves when an image upload fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        blob: async () => new Blob(["image"], { type: "image/png" }),
      }),
    );
    mocks.upload.mockRejectedValue(new Error("upload offline"));
    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{ elements, appState: {}, files: {} }}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    files.file = {
      id: "file",
      dataURL: "data:image/png;base64,new",
      mimeType: "image/png",
      created: 0,
    };
    emitChange(elements, state);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("保存失败");
    expect(files.file.dataURL).toBe("data:image/png;base64,new");
  });
  it("connects media in the existing canvas, saves, follows transforms, and supports undo snapshots", async () => {
    mocks.loadInitialData = true;
    const target = {
      ...elements[0],
      id: "target",
      x: 300,
      customData: { title: "Target" },
    } as ExcalidrawElement;
    elements.push(target);
    const original = [...elements];
    const props = {
      canvasId: "canvas",
      projectId: "project",
      accessToken: "token",
      initialContent: { elements, appState: {}, files: { file: storedFile } },
    };
    const view = render(<CanvasEditor {...props} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    expect(screen.queryByRole("button", { name: "节点视图" })).toBeNull();
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Canvas image 输出 image" }),
      { key: "Enter" },
    );
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Target 输入 image" }),
      { key: "Enter" },
    );
    const connected = [...elements];
    expect(mocks.api?.updateScene).toHaveBeenCalledWith(
      expect.objectContaining({ captureUpdate: "IMMEDIATELY" }),
    );
    expect(elements[0]?.customData?.title).toBe("Canvas image");
    expect(screen.getAllByRole("button", { name: /选择连接/ })).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    const saved = mocks.save.mock.lastCall?.[2];
    expect(saved.connections).toEqual([
      expect.objectContaining({
        fromElementId: "image",
        toElementId: "target",
        dataType: "image",
      }),
    ]);
    emitChange(
      connected.map((element) => ({
        ...element,
        x: element.x + 50,
        angle: Math.PI / 2,
      })),
      { ...state, zoom: { value: 2 }, scrollX: 10 },
    );
    expect(
      screen
        .getByRole("button", { name: "Canvas image 输出 image" })
        .getAttribute("cx"),
    ).toBe("220");
    emitChange(
      connected.map((element) =>
        element.id === "target" ? { ...element, isDeleted: true } : element,
      ),
      state,
    );
    expect(screen.queryByRole("button", { name: /选择连接/ })).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.save.mock.lastCall?.[2].connections).toEqual([]);
    emitChange(connected, state);
    expect(screen.getAllByRole("button", { name: /选择连接/ })).toHaveLength(1);
    emitChange(original, state);
    expect(screen.queryByRole("button", { name: /选择连接/ })).toBeNull();
    emitChange(connected, state);
    view.unmount();
    render(<CanvasEditor {...props} initialContent={saved} />);
    expect(screen.getAllByRole("button", { name: /选择连接/ })).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const line = screen.getByRole("button", { name: /选择连接/ });
    fireEvent.click(line);
    expect(screen.getByRole("button", { name: /选择连接/ })).toBe(line);
    fireEvent.keyDown(line, { key: "Delete" });
    expect(screen.queryByRole("button", { name: /选择连接/ })).toBeNull();
    expect(elements.every((element) => !element.isDeleted)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.save.mock.lastCall?.[2].connections).toEqual([]);
  });

  it.each([
    { mixed: false, key: "Delete" },
    { mixed: true, key: "Delete" },
    { mixed: false, key: "Backspace" },
    { mixed: true, key: "Backspace" },
  ])(
    "deletes only marquee connections with $key in one history update (mixed elements: $mixed)",
    async ({ mixed, key }) => {
      mocks.loadInitialData = true;
      const image = elements[0];
      if (!image) throw new Error("Missing image fixture");
      elements = [
        image,
        { ...image, id: "target", x: 300 },
        { ...image, id: "source2", y: 200 },
        { ...image, id: "target2", x: 300, y: 200 },
        { ...image, id: "source3", y: 400 },
        { ...image, id: "target3", x: 300, y: 400 },
      ];
      const connections = [
        {
          id: "first",
          fromElementId: "image",
          toElementId: "target",
          dataType: "image",
        },
        {
          id: "second",
          fromElementId: "source2",
          toElementId: "target2",
          dataType: "image",
        },
        {
          id: "third",
          fromElementId: "source3",
          toElementId: "target3",
          dataType: "image",
        },
      ];
      render(
        <CanvasEditor
          canvasId="canvas"
          projectId="project"
          accessToken="token"
          initialContent={{
            elements,
            appState: {},
            files: { file: storedFile },
            connections,
          }}
        />,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2);
      });
      const before = [...elements];
      emitChange(elements, {
        ...state,
        selectedElementIds: mixed ? { image: true, source3: true } : {},
        selectionElement: { x: 150, y: 40, width: 80, height: 220 },
      });
      emitChange(elements, { ...state, selectionElement: null });
      expect(
        screen
          .getByRole("button", { name: "选择连接 first" })
          .getAttribute("aria-pressed"),
      ).toBe("true");
      expect(
        screen
          .getByRole("button", { name: "选择连接 second" })
          .getAttribute("aria-pressed"),
      ).toBe("true");
      if (!mocks.api) throw new Error("API not ready");
      vi.mocked(mocks.api.updateScene).mockClear();
      fireEvent.keyDown(screen.getByRole("application"), { key });
      expect(mocks.api.updateScene).toHaveBeenCalledTimes(1);
      expect(mocks.nativeDelete).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(screen.getByRole("application"));
      expect(
        vi
          .mocked(mocks.api.updateScene)
          .mock.calls.filter(
            ([scene]) => scene.captureUpdate === "IMMEDIATELY",
          ),
      ).toHaveLength(1);
      expect(mocks.api.updateScene).toHaveBeenCalledWith(
        expect.objectContaining({ captureUpdate: "IMMEDIATELY" }),
      );
      expect(
        elements
          .filter((element) => element.isDeleted)
          .map((element) => element.id),
      ).toEqual([]);
      expect(state.selectedElementIds).toEqual(
        mixed ? { image: true, source3: true } : {},
      );
      expect(
        screen.queryByRole("button", { name: "选择连接 first" }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "选择连接 second" }),
      ).toBeNull();
      expect(
        screen.queryAllByRole("button", { name: /选择连接/ }),
      ).toHaveLength(1);
      const after = [...elements];
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });
      expect(mocks.save.mock.lastCall?.[2].connections).toEqual([
        connections[2],
      ]);
      expect(
        mocks.save.mock.lastCall?.[2].elements.every(
          (element: ExcalidrawElement) => !element.isDeleted,
        ),
      ).toBe(true);
      emitChange(before, { ...state, selectedElementIds: {} });
      expect(screen.getAllByRole("button", { name: /选择连接/ })).toHaveLength(
        3,
      );
      emitChange(after, state);
      expect(
        screen.queryAllByRole("button", { name: /选择连接/ }),
      ).toHaveLength(1);
    },
  );

  it.each(["click", "Enter", " ", "Delete", "Backspace"])(
    "deletes only the connection with %s while components stay selected",
    async (action) => {
      mocks.loadInitialData = true;
      const image = elements[0];
      if (!image) throw new Error("Missing image fixture");
      elements.push({ ...image, id: "target", x: 300 });
      state = { ...state, selectedElementIds: { image: true, target: true } };
      const selected = state.selectedElementIds;
      render(
        <CanvasEditor
          canvasId="canvas"
          projectId="project"
          accessToken="token"
          initialContent={{
            elements,
            appState: {},
            files: { file: storedFile },
            connections: [
              {
                id: "edge",
                fromElementId: "image",
                toElementId: "target",
                dataType: "image",
              },
            ],
          }}
        />,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2);
      });
      const line = screen.getByRole("button", { name: "选择连接 edge" });
      if (action === "Delete" || action === "Backspace") {
        fireEvent.click(line, { shiftKey: true });
        fireEvent.keyDown(line, { key: action });
      } else {
        fireEvent.pointerEnter(line);
        const button = screen.getByRole("button", { name: "删除连接 edge" });
        if (action === "click") fireEvent.click(button);
        else fireEvent.keyDown(button, { key: action });
      }
      expect(
        screen.queryByRole("button", { name: "选择连接 edge" }),
      ).toBeNull();
      expect(mocks.nativeDelete).not.toHaveBeenCalled();
      expect(elements).toHaveLength(2);
      expect(elements.every((element) => !element.isDeleted)).toBe(true);
      expect(state.selectedElementIds).toEqual(selected);
    },
  );

  it("hydrates top-level persisted connections into native scene history", async () => {
    mocks.loadInitialData = true;
    elements.push({
      ...elements[0],
      id: "target",
      x: 300,
    } as ExcalidrawElement);
    const connection = {
      id: "persisted",
      fromElementId: "image",
      toElementId: "target",
      dataType: "image",
    };
    render(
      <CanvasEditor
        canvasId="canvas"
        projectId="project"
        accessToken="token"
        initialContent={{
          elements,
          appState: {},
          files: { file: storedFile },
          connections: [connection],
        }}
      />,
    );
    expect(
      screen.getByRole("button", { name: "选择连接 persisted" }),
    ).toBeTruthy();
    expect(elements[0]?.customData?.connections).toEqual([connection]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.save.mock.lastCall?.[2].connections).toEqual([connection]);
  });
});
