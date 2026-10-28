import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CanvasConnectionOverlay,
  getPortScreenPosition,
} from "../src/components/canvas-connection-overlay";
import type {
  ExcalidrawAppState,
  ExcalidrawElement,
} from "../src/lib/excalidraw-types";

const source: ExcalidrawElement = {
  id: "source",
  type: "image",
  x: 10,
  y: 20,
  width: 100,
  height: 80,
  angle: 0,
};
const target: ExcalidrawElement = { ...source, id: "target", x: 300 };
const view = { zoom: { value: 1 }, scrollX: 0, scrollY: 0 };
const connection = {
  id: "edge",
  fromElementId: "source",
  toElementId: "target",
  dataType: "image" as const,
};

beforeEach(() => {
  class TestPointerEvent extends MouseEvent {
    pointerId = 1;
  }
  vi.stubGlobal("PointerEvent", TestPointerEvent);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(elements = [source, target]) {
  const create = vi.fn();
  const remove = vi.fn();
  const result = render(
    <CanvasConnectionOverlay
      elements={elements}
      connections={[]}
      appState={view}
      onConnectionCreate={create}
      onConnectionsDelete={remove}
      onConnectionSelect={vi.fn()}
    />,
  );
  return { ...result, create, remove };
}

function setupSelection() {
  const remove = vi.fn();
  const select = vi.fn();
  const props = {
    elements: [
      source,
      target,
      { ...source, id: "source2", y: 220 },
      { ...target, id: "target2", y: 220 },
      { ...source, id: "source3", y: 420 },
      { ...target, id: "target3", y: 420 },
    ],
    connections: [
      connection,
      {
        ...connection,
        id: "second",
        fromElementId: "source2",
        toElementId: "target2",
      },
      {
        ...connection,
        id: "third",
        fromElementId: "source3",
        toElementId: "target3",
      },
    ],
    onConnectionCreate: vi.fn(),
    onConnectionsDelete: remove,
    onConnectionSelect: select,
  };
  const content = (
    appState: Pick<
      ExcalidrawAppState,
      "zoom" | "scrollX" | "scrollY" | "selectionElement"
    >,
  ) => (
    <div>
      <canvas data-testid="native-canvas" />
      <CanvasConnectionOverlay {...props} appState={appState} />
    </div>
  );
  const { rerender } = render(content(view));
  return {
    remove,
    select,
    canvas: screen.getByTestId("native-canvas"),
    line: (id: string) =>
      screen.getByRole("button", { name: `选择连接 ${id}` }),
    updateView: (appState: Parameters<typeof content>[0]) =>
      rerender(content(appState)),
  };
}

describe("canvas connection overlay", () => {
  it("toggles multiple lines with Shift and deletes the selection in one call", () => {
    const { line, remove, select } = setupSelection();
    fireEvent.click(line("edge"));
    expect(select).toHaveBeenLastCalledWith(false);
    fireEvent.click(line("second"), { shiftKey: true });
    expect(select).toHaveBeenLastCalledWith(true);
    expect(line("edge").getAttribute("aria-pressed")).toBe("true");
    expect(line("second").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(line("edge"), { shiftKey: true });
    expect(line("edge").getAttribute("aria-pressed")).toBe("false");
    fireEvent.keyDown(line("edge"), { key: "Enter", shiftKey: true });
    fireEvent.keyDown(line("edge"), { key: "Backspace" });
    expect(remove).toHaveBeenCalledExactlyOnceWith(["second", "edge"]);
    expect(line("third").getAttribute("aria-pressed")).toBe("false");
  });

  it.each([
    { ...view, selectionElement: { x: 150, y: 50, width: 90, height: 230 } },
    {
      zoom: { value: 2 },
      scrollX: -80,
      scrollY: 35,
      selectionElement: { x: 240, y: 280, width: -90, height: -230 },
    },
    {
      zoom: { value: 0.5 },
      scrollX: 80,
      scrollY: -35,
      selectionElement: { x: 150, y: 50, width: 90, height: 230 },
    },
  ])(
    "selects crossing curves with neither endpoint inside the marquee at zoom $zoom.value",
    (appState) => {
      const { canvas, line, updateView, remove } = setupSelection();
      fireEvent.pointerDown(canvas, { button: 0 });
      updateView(appState);
      expect(line("edge").getAttribute("aria-pressed")).toBe("true");
      expect(line("second").getAttribute("aria-pressed")).toBe("true");
      expect(line("third").getAttribute("aria-pressed")).toBe("false");
      updateView({ ...appState, selectionElement: null });
      fireEvent.keyDown(canvas, { key: "Delete" });
      expect(remove).toHaveBeenCalledExactlyOnceWith(["edge", "second"]);
    },
  );

  it("adds a Shift marquee to existing lines and clears on exclusive or empty selection", () => {
    const { canvas, line, updateView, remove } = setupSelection();
    fireEvent.click(line("edge"));
    fireEvent.pointerDown(canvas, { button: 0, shiftKey: true });
    const selectionElement = { x: 150, y: 250, width: 90, height: 20 };
    updateView({ ...view, selectionElement });
    expect(line("edge").getAttribute("aria-pressed")).toBe("true");
    expect(line("second").getAttribute("aria-pressed")).toBe("true");
    updateView({ ...view, selectionElement: null });
    fireEvent.pointerDown(canvas, { button: 0 });
    updateView({ ...view, selectionElement });
    expect(line("edge").getAttribute("aria-pressed")).toBe("false");
    expect(line("second").getAttribute("aria-pressed")).toBe("true");
    updateView({ ...view, selectionElement: null });
    fireEvent.pointerDown(canvas, { button: 0 });
    fireEvent.keyDown(canvas, { key: "Delete" });
    expect(remove).not.toHaveBeenCalled();
  });

  it("ignores empty parts of a curved line's bounding box", () => {
    const props = {
      elements: [source, { ...target, y: 220 }],
      connections: [connection],
      onConnectionCreate: vi.fn(),
      onConnectionsDelete: vi.fn(),
      onConnectionSelect: vi.fn(),
    };
    const { rerender } = render(
      <CanvasConnectionOverlay
        {...props}
        appState={{
          ...view,
          selectionElement: { x: 120, y: 230, width: 10, height: 10 },
        }}
      />,
    );
    expect(
      screen
        .getByRole("button", { name: "选择连接 edge" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    rerender(
      <CanvasConnectionOverlay
        {...props}
        appState={{
          ...view,
          selectionElement: { x: 200, y: 155, width: 10, height: 10 },
        }}
      />,
    );
    expect(
      screen
        .getByRole("button", { name: "选择连接 edge" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("transforms ports for translation, zoom, resizing, and rotation", () => {
    expect(getPortScreenPosition(source, "input", view)).toEqual([10, 60]);
    expect(
      getPortScreenPosition(source, "output", {
        zoom: { value: 2 },
        scrollX: -10,
        scrollY: 5,
      }),
    ).toEqual([200, 130]);
    const rotated = getPortScreenPosition(
      { ...source, angle: Math.PI / 2 },
      "output",
      view,
    );
    expect(rotated[0]).toBeCloseTo(60);
    expect(rotated[1]).toBeCloseTo(110);
    expect(
      getPortScreenPosition({ ...source, width: 200 }, "output", view),
    ).toEqual([210, 60]);
  });

  it("drags from an output to a compatible input using coordinates relative to the canvas", () => {
    const { create } = setup();
    vi.spyOn(
      screen.getByLabelText("组件连接"),
      "getBoundingClientRect",
    ).mockReturnValue({ left: 40, top: 30 } as DOMRect);
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "source 输出 image" }),
      { button: 0, clientX: 150, clientY: 90 },
    );
    fireEvent.pointerMove(window, { clientX: 250, clientY: 100 });
    expect(screen.getByLabelText("正在连接")).toBeTruthy();
    fireEvent.pointerUp(window, { clientX: 340, clientY: 90 });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        fromElementId: "source",
        toElementId: "target",
        dataType: "image",
      }),
    );
    expect(screen.queryByLabelText("正在连接")).toBeNull();
  });

  it.each(["blank", "self", "cancel", "escape", "blur", "incompatible"])(
    "cancels %s without creating a connection",
    (reason) => {
      const { create } = setup(
        reason === "incompatible"
          ? [
              { ...source, type: "embeddable", customData: { isVideo: true } },
              target,
            ]
          : [source, target],
      );
      fireEvent.pointerDown(
        screen.getByRole("button", { name: /source 输出/ }),
        { button: 0 },
      );
      if (reason === "cancel") fireEvent.pointerCancel(window);
      else if (reason === "escape")
        fireEvent.keyDown(window, { key: "Escape" });
      else if (reason === "blur") fireEvent.blur(window);
      else
        fireEvent.pointerUp(window, {
          clientX: reason === "self" ? 10 : reason === "blank" ? 1000 : 300,
          clientY: 60,
        });
      expect(create).not.toHaveBeenCalled();
      expect(screen.queryByLabelText("正在连接")).toBeNull();
    },
  );

  it("supports keyboard connection and keeps the port radius fixed while zooming", () => {
    const { create, remove, rerender } = setup();
    fireEvent.keyDown(
      screen.getByRole("button", { name: "source 输出 image" }),
      { key: "Enter" },
    );
    fireEvent.keyDown(
      screen.getByRole("button", { name: "target 输入 image" }),
      { key: "Enter" },
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        fromElementId: "source",
        toElementId: "target",
        dataType: "image",
      }),
    );
    rerender(
      <CanvasConnectionOverlay
        elements={[source, target]}
        connections={[]}
        appState={{ ...view, zoom: { value: 2 } }}
        onConnectionCreate={create}
        onConnectionsDelete={remove}
        onConnectionSelect={vi.fn()}
      />,
    );
    const output = screen.getByRole("button", { name: "source 输出 image" });
    expect(output.getAttribute("r")).toBe("8");
    expect(output.getAttribute("cx")).toBe("220");
  });

  it.each(["Delete", "Backspace"])(
    "selects connections and deletes with %s without confirmation",
    (key) => {
      const create = vi.fn();
      const remove = vi.fn();
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const props = {
        elements: [source, target],
        connections: [connection],
        appState: view,
        onConnectionCreate: create,
        onConnectionsDelete: remove,
        onConnectionSelect: vi.fn(),
      };
      const { rerender } = render(<CanvasConnectionOverlay {...props} />);
      const line = screen.getByRole("button", { name: "选择连接 edge" });
      const before = line.querySelector("path")?.getAttribute("d");
      fireEvent.click(line);
      expect(document.activeElement).toBe(line);
      fireEvent.keyDown(line, { key: "Enter" });
      fireEvent.keyDown(line, { key: " " });
      expect(remove).not.toHaveBeenCalled();
      expect(fireEvent.keyDown(line, { key })).toBe(false);
      expect(remove).toHaveBeenCalledWith(["edge"]);
      expect(remove).toHaveBeenCalledOnce();
      expect(confirm).not.toHaveBeenCalled();
      rerender(
        <CanvasConnectionOverlay
          {...props}
          elements={[{ ...source, x: 50, angle: Math.PI }, target]}
        />,
      );
      expect(
        screen
          .getByRole("button", { name: "选择连接 edge" })
          .querySelector("path")
          ?.getAttribute("d"),
      ).not.toBe(before);
      rerender(
        <CanvasConnectionOverlay
          {...props}
          elements={[source, { ...target, isDeleted: true }]}
        />,
      );
      expect(
        screen.queryByRole("button", { name: "选择连接 edge" }),
      ).toBeNull();
    },
  );

  it("clears connection selection on Escape or when focus moves to an editor", () => {
    const remove = vi.fn();
    const onKeyDown = vi.fn();
    render(
      <div onKeyDown={onKeyDown}>
        <CanvasConnectionOverlay
          elements={[source, target]}
          connections={[connection]}
          appState={view}
          onConnectionCreate={vi.fn()}
          onConnectionsDelete={remove}
          onConnectionSelect={vi.fn()}
        />
        <textarea aria-label="提示词" />
      </div>,
    );
    const line = screen.getByRole("button", { name: "选择连接 edge" });
    fireEvent.click(line);
    fireEvent.keyDown(line, { key: "Escape" });
    expect(document.activeElement).not.toBe(line);
    expect(onKeyDown).not.toHaveBeenCalled();
    fireEvent.click(line);
    const editor = screen.getByRole("textbox", { name: "提示词" });
    editor.focus();
    expect(document.activeElement).toBe(editor);
    fireEvent.keyDown(editor, { key: "Backspace" });
    expect(remove).not.toHaveBeenCalled();
    expect(onKeyDown).toHaveBeenCalledOnce();
    fireEvent.click(line);
    fireEvent.keyDown(line, { key: "Delete" });
    expect(remove).toHaveBeenCalledWith(["edge"]);
    expect(onKeyDown).toHaveBeenCalledOnce();
  });
});
