import "@testing-library/jest-dom/vitest";
import { ImageEraseEditor } from "@/components/workflow/nodes/image-erase-editor";
import type { WorkflowCanvasContextValue } from "@/components/workflow/types";
import { WorkflowCanvasContext } from "@/components/workflow/workflow-context";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("preserves tool sizes and hides the brush ring outside the visible image", () => {
  render(
    <WorkflowCanvasContext.Provider
      value={{ imageModels: [] } as unknown as WorkflowCanvasContextValue}
    >
      <ImageEraseEditor
        assetId="fixture"
        nodeId="image"
        left={0}
        top={0}
        width={200}
        height={200}
        onSettings={vi.fn()}
        onClose={vi.fn()}
      />
    </WorkflowCanvasContext.Provider>,
  );
  const original = screen.getByAltText("擦除原图");
  Object.defineProperties(original, {
    naturalWidth: { value: 400 },
    naturalHeight: { value: 400 },
  });
  fireEvent.load(original);
  const canvas = screen.getByLabelText<HTMLCanvasElement>("擦除选区");
  const stage = canvas.parentElement!.parentElement!;
  vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 200, 200),
  );
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
    new DOMRect(-25, -25, 250, 250),
  );
  const ring = () => stage.querySelector("[aria-hidden=true]");
  const hover = (x: number) =>
    fireEvent(
      canvas,
      new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: 60 }),
    );
  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));

  fireEvent.change(screen.getByRole("slider", { name: "画笔粗细" }), {
    target: { value: 40 },
  });
  click("放大");
  expect(screen.getByLabelText("当前缩放")).toHaveTextContent("125%");
  hover(180);
  expect(ring()).toHaveStyle({ left: "180px", top: "60px", width: "40px" });
  hover(210);
  expect(ring()).toBeNull();
  hover(180);
  expect(ring()).not.toBeNull();
  vi.spyOn(canvas, "getContext").mockReturnValue(null);
  fireEvent.pointerCancel(canvas);
  expect(ring()).toBeNull();
  click("橡皮");
  expect(screen.getByRole("slider", { name: "橡皮粗细" })).toHaveValue("24");
  hover(180);
  expect(ring()).toHaveStyle({ width: "24px" });
  click("矩形");
  expect(ring()).toBeNull();
  expect(canvas).toHaveClass("cursor-crosshair");
  expect(screen.getByRole("slider", { name: "矩形粗细" })).toBeDisabled();
  click("画笔");
  expect(screen.getByRole("slider", { name: "画笔粗细" })).toHaveValue("40");
});
