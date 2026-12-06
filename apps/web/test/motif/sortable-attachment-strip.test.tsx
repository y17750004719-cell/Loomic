import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
import { SortableAttachmentStrip } from "@/components/ui/motif/sortable-attachment-strip";

it("uses the same ordering callback for pointer and keyboard gestures", () => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  const onReorder = vi.fn();
  const onPreview = vi.fn();
  const canvasDown = vi.fn();
  render(
    <div onPointerDown={canvasDown}>
      <SortableAttachmentStrip
        items={[
          { id: "a", name: "A", onPreview },
          { id: "b", name: "B", onPreview },
        ]}
        onReorder={onReorder}
      />
    </div>,
  );
  const button = screen.getByRole("button", { name: "预览 A" });
  const rows = screen.getAllByRole("listitem");
  for (const [index, row] of rows.entries())
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue(
      new DOMRect(index * 60, 0, 56, 56),
    );
  fireEvent.pointerDown(button, { clientX: 10, button: 0 });
  fireEvent.pointerUp(button, { clientX: 14 });
  fireEvent.click(button, { detail: 1 });
  expect(onPreview).toHaveBeenCalledTimes(1);
  expect(onReorder).not.toHaveBeenCalled();
  fireEvent.pointerDown(button, { clientX: 10, button: 0 });
  fireEvent.pointerMove(button, { clientX: 80 });
  fireEvent.pointerUp(button, { clientX: 80 });
  fireEvent.click(button, { detail: 1 });
  expect(onReorder).toHaveBeenCalledWith(0, 1);
  expect(onPreview).toHaveBeenCalledTimes(1);
  expect(canvasDown).not.toHaveBeenCalled();
  fireEvent.keyDown(button, { key: "ArrowRight", altKey: true });
  expect(onReorder).toHaveBeenCalledTimes(2);
  expect(screen.getByText("A已移到第 2 项，共 2 项")).toHaveAttribute(
    "aria-live",
    "polite",
  );
});

it("renders attachment upload, retry and removal states", () => {
  const onRetry = vi.fn();
  const onRemove = vi.fn();
  render(
    <SortableAttachmentStrip
      items={[
        { id: "a", name: "A", progress: 35 },
        { id: "b", name: "B", status: "error", onRetry },
        { id: "c", name: "C", onRemove },
      ]}
      onReorder={vi.fn()}
    />,
  );
  expect(screen.getByRole("progressbar", { name: "A" })).toHaveAttribute(
    "aria-valuenow",
    "35",
  );
  expect(screen.getByRole("group", { name: "B" })).toHaveAttribute(
    "data-state",
    "error",
  );
  fireEvent.click(screen.getByRole("button", { name: "重试 B" }));
  fireEvent.click(screen.getByRole("button", { name: "移除 C" }));
  expect(onRetry).toHaveBeenCalledOnce();
  expect(onRemove).toHaveBeenCalledOnce();
});

it("ignores a drag when the source index is no longer in bounds", () => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  const onReorder = vi.fn();
  const second = { id: "b", name: "B", onPreview: vi.fn() };
  const { rerender } = render(
    <SortableAttachmentStrip
      items={[{ id: "a", name: "A" }, second]}
      onReorder={onReorder}
    />,
  );
  const button = screen.getByRole("button", { name: "预览 B" });
  fireEvent.pointerDown(button, { button: 0, clientX: 70 });
  rerender(<SortableAttachmentStrip items={[second]} onReorder={onReorder} />);
  fireEvent.pointerUp(button, { clientX: 10 });
  expect(onReorder).not.toHaveBeenCalled();
});
