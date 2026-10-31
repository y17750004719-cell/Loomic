import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CanvasRefImagePicker } from "../src/components/canvas/canvas-ref-image-picker";
import type { ExcalidrawElement } from "../src/lib/excalidraw-types";

const image: ExcalidrawElement = {
  id: "image",
  type: "image",
  fileId: "file",
  x: 50,
  y: 60,
  width: 100,
  height: 60,
  angle: Math.PI / 2,
  customData: { title: "参考图片" },
};
const target: ExcalidrawElement = {
  ...image,
  id: "target",
  type: "rectangle",
  customData: { type: "image-generator" },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("canvas reference image selection", () => {
  it.each([
    {
      name: "rotated image",
      elements: [target, image],
      x: 345,
      y: 220,
      id: "image",
    },
    {
      name: "topmost overlapping image",
      elements: [target, image, { ...image, id: "topmost" }],
      x: 345,
      y: 300,
      id: "topmost",
    },
  ])(
    "picks the $name with a viewport offset, scrolling and zoom",
    ({ elements, x, y, id }) => {
      vi.stubGlobal("PointerEvent", MouseEvent);
      const onSelect = vi.fn(() => null);
      const canvasRef: { current: HTMLDivElement | null } = { current: null };
      render(
        <div ref={canvasRef}>
          <canvas data-testid="native-canvas" />
          <CanvasRefImagePicker
            canvasRef={canvasRef}
            elements={elements}
            connections={[]}
            appState={{ scrollX: 10, scrollY: 20, zoom: { value: 2 } }}
            targetId="target"
            onSelect={onSelect}
            onCancel={vi.fn()}
          />
        </div>,
      );
      const canvas = screen.getByTestId("native-canvas");
      if (!canvasRef.current) throw new Error("Canvas not mounted");
      vi.spyOn(canvasRef.current, "getBoundingClientRect").mockReturnValue(
        new DOMRect(125, 80, 1000, 800),
      );
      fireEvent.pointerDown(canvas, { button: 2, clientX: x, clientY: y });
      fireEvent.click(canvas, { button: 2, clientX: x, clientY: y });
      fireEvent.pointerDown(canvas, { button: 0, clientX: 265, clientY: 250 });
      fireEvent.click(canvas, { button: 0, clientX: 265, clientY: 250 });
      expect(onSelect).not.toHaveBeenCalled();
      fireEvent.pointerDown(canvas, { button: 0, clientX: x, clientY: y });
      fireEvent.click(canvas, { button: 0, clientX: x, clientY: y });
      expect(onSelect).toHaveBeenCalledExactlyOnceWith(id);
    },
  );

  it("keeps native dragging, zoom, hand-tool panning and Space panning available", () => {
    vi.stubGlobal("PointerEvent", MouseEvent);
    const canvasRef: { current: HTMLDivElement | null } = { current: null };
    const onSelect = vi.fn(() => null);
    let tool = "selection";
    render(
      <div ref={canvasRef}>
        <canvas data-testid="native-canvas" />
        <CanvasRefImagePicker
          canvasRef={canvasRef}
          elements={[image, target]}
          connections={[]}
          appState={{ scrollX: 0, scrollY: 0, zoom: { value: 1 } }}
          targetId="target"
          onSelect={onSelect}
          onCancel={vi.fn()}
          excalidrawApi={{
            getAppState: () => ({
              scrollX: 0,
              scrollY: 0,
              zoom: { value: 1 },
              width: 1000,
              height: 800,
              activeTool: { type: tool },
            }),
          }}
        />
      </div>,
    );
    const canvas = screen.getByTestId("native-canvas");
    const down = () =>
      fireEvent.pointerDown(canvas, { button: 0, clientX: 100, clientY: 90 });
    const click = () =>
      fireEvent.click(canvas, { button: 0, clientX: 100, clientY: 90 });
    expect(down()).toBe(true);
    fireEvent.pointerMove(canvas, { clientX: 130, clientY: 90 });
    click();
    expect(fireEvent.wheel(canvas, { deltaY: 100, ctrlKey: true })).toBe(true);
    tool = "hand";
    down();
    click();
    tool = "selection";
    fireEvent.keyDown(document, { key: " ", code: "Space" });
    down();
    click();
    fireEvent.keyUp(document, { key: " ", code: "Space" });
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByText("图片选择模式")).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    down();
    click();
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("image");
  });

  it("uses Tab to move between images and cancel while keeping the controls bounded", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn(() => null);
    render(
      <CanvasRefImagePicker
        elements={[
          image,
          { ...image, id: "second", customData: { title: "第二张" } },
          target,
        ]}
        connections={[]}
        appState={{ scrollX: 0, scrollY: 0, zoom: { value: 1 } }}
        targetId="target"
        onSelect={onSelect}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(2);
    await user.tab();
    expect(
      screen.getByRole("button", { name: "选择参考图 第二张" }),
    ).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "退出" })).toHaveFocus();
    await user.tab({ shift: true });
    await user.keyboard(" ");
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("second");
  });

  it("highlights connectable images with the scene transforms and selects with the keyboard once", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn(() => null);
    const onCancel = vi.fn();
    const connected = { ...image, id: "connected" };
    const cycle = { ...image, id: "cycle" };
    render(
      <CanvasRefImagePicker
        elements={[
          target,
          image,
          connected,
          cycle,
          { ...image, id: "deleted", isDeleted: true },
          { ...image, id: "locked", locked: true },
          {
            ...target,
            id: "unfinished",
            customData: { type: "image-generator", status: "generating" },
          },
          {
            ...image,
            id: "image-placeholder",
            customData: { type: "image-generator", status: "generating" },
          },
          { ...image, id: "video", type: "embeddable", link: "clip.mp4" },
          {
            ...image,
            id: "disabled",
            customData: { connectionEnabled: false },
          },
        ]}
        connections={[
          {
            id: "existing",
            fromElementId: "connected",
            toElementId: "target",
            dataType: "image",
          },
          {
            id: "cycle-edge",
            fromElementId: "target",
            toElementId: "cycle",
            dataType: "image",
          },
        ]}
        appState={{ scrollX: 10, scrollY: 20, zoom: { value: 2 } }}
        targetId="target"
        onSelect={onSelect}
        onCancel={onCancel}
      />,
    );
    const button = screen.getByRole("button", { name: "选择参考图 参考图片" });
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("x", "120");
    expect(button).toHaveAttribute("y", "160");
    expect(button).toHaveAttribute("width", "200");
    expect(button).toHaveAttribute("height", "120");
    expect(button).toHaveStyle({ transform: `rotate(${Math.PI / 2}rad)` });
    await user.tab();
    expect(screen.getByRole("button", { name: "退出" })).toHaveFocus();
    await user.tab({ shift: true });
    await user.keyboard("{Enter}");
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("image");
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("allows retry after an unavailable image and removes its Escape listener on unmount", () => {
    const onSelect = vi
      .fn()
      .mockReturnValueOnce("图片尚未加载完成，请稍后重试")
      .mockReturnValue(null);
    const onCancel = vi.fn();
    const { unmount } = render(
      <CanvasRefImagePicker
        elements={[target, image]}
        connections={[]}
        appState={{ scrollX: 0, scrollY: 0, zoom: { value: 1 } }}
        targetId="target"
        onSelect={onSelect}
        onCancel={onCancel}
      />,
    );
    const button = screen.getByRole("button", { name: "选择参考图 参考图片" });
    fireEvent.click(button);
    expect(screen.getByRole("alert")).toHaveTextContent("图片尚未加载完成");
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
    unmount();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
