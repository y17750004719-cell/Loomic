import "@testing-library/jest-dom/vitest";
import {
  CompareSlider,
  CompareSliderAfter,
  CompareSliderBefore,
  CompareSliderHandle,
  CompareSliderLabel,
} from "@/components/ui/motif/compare-slider";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";

function Slider(props: ComponentProps<typeof CompareSlider>) {
  return (
    <CompareSlider data-testid="frame" {...props}>
      <CompareSliderAfter>
        <CompareSliderLabel>改图</CompareSliderLabel>
      </CompareSliderAfter>
      <CompareSliderBefore>
        <CompareSliderLabel>原图</CompareSliderLabel>
      </CompareSliderBefore>
      <CompareSliderHandle />
    </CompareSlider>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("defaults to 50% and clips each label inside its image layer", () => {
  render(<Slider />);
  expect(screen.getByText("原图").parentElement).toHaveStyle({
    clipPath: "inset(0 50% 0 0)",
  });
  expect(screen.getByText("改图").parentElement).toHaveStyle({
    clipPath: "inset(0 0 0 50%)",
  });
  expect(
    screen.getByRole("slider", { name: "图片对比分割线" }),
  ).toHaveAttribute("aria-valuetext", "前图占比 50%");
});

it("supports all arrows, coarse steps and keyboard endpoints", () => {
  render(<Slider />);
  const handle = screen.getByRole("slider");
  for (const [key, shiftKey, value] of [
    ["ArrowLeft", false, 49],
    ["ArrowRight", false, 50],
    ["ArrowDown", true, 40],
    ["ArrowUp", true, 50],
    ["ArrowLeft", true, 40],
    ["ArrowRight", true, 50],
    ["Home", false, 0],
    ["ArrowLeft", false, 0],
    ["End", false, 100],
    ["ArrowRight", false, 100],
  ] as const) {
    fireEvent.keyDown(handle, { key, shiftKey });
    expect(handle).toHaveAttribute("aria-valuenow", String(value));
    expect(handle).toHaveAttribute("aria-valuetext", `前图占比 ${value}%`);
  }
});

it("jumps on primary press, captures a drag and stops tracking after release or cancellation", () => {
  class TestPointerEvent extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
    }
  }
  vi.stubGlobal("PointerEvent", TestPointerEvent);
  const callback = vi.fn();
  const capture = vi.fn();
  const release = vi.fn();
  render(<Slider onPositionChange={callback} />);
  const frame = screen.getByTestId("frame");
  Object.assign(frame, {
    getBoundingClientRect: () => new DOMRect(100, 0, 200, 150),
    hasPointerCapture: () => true,
    setPointerCapture: capture,
    releasePointerCapture: release,
  });
  fireEvent.pointerDown(frame, { button: 2, clientX: 290 });
  const handle = screen.getByRole("slider");
  expect(handle).not.toHaveFocus();
  fireEvent.pointerDown(frame, { button: 0, clientX: 150 });
  expect(handle).toHaveFocus();
  fireEvent.pointerMove(frame, { pointerId: 2, clientX: 110 });
  fireEvent.pointerMove(frame, { clientX: 350 });
  fireEvent.pointerUp(frame);
  fireEvent.pointerMove(frame, { clientX: 180 });
  fireEvent.pointerDown(frame, { button: 0, clientX: 200 });
  fireEvent.pointerCancel(frame);
  fireEvent.pointerMove(frame, { clientX: 180 });
  expect(capture.mock.calls).toEqual([[1], [1]]);
  expect(release.mock.calls).toEqual([[1], [1]]);
  expect(callback.mock.calls.flat()).toEqual([0.25, 1, 0.5]);
});

it("prevents native image dragging and keeps a finite position at zero width", () => {
  const onPositionChange = vi.fn();
  const onDragStart = vi.fn();
  vi.stubGlobal("PointerEvent", MouseEvent);
  render(
    <Slider
      defaultPosition={Number.NaN}
      onPositionChange={onPositionChange}
      onDragStart={onDragStart}
    />,
  );
  const frame = screen.getByTestId("frame");
  expect(frame.getBoundingClientRect().width).toBe(0);
  fireEvent.pointerDown(frame, { button: 0 });
  fireEvent.pointerMove(frame, { clientX: 50 });
  fireEvent.pointerUp(frame);
  expect(onPositionChange).not.toHaveBeenCalled();
  expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "50");
  expect(fireEvent.dragStart(screen.getByText("原图"))).toBe(false);
  expect(onDragStart).toHaveBeenCalledOnce();
});

it("in handle-only mode leaves the image available for panning and focuses the splitter from its hit area", () => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  const onPositionChange = vi.fn();
  const capture = vi.fn();
  render(<Slider dragMode="handle-only" onPositionChange={onPositionChange} />);
  const frame = screen.getByTestId("frame");
  const handle = screen.getByRole("slider");
  const hit = handle.querySelector('[data-slot="compare-slider-handle-hit"]');
  if (!hit) throw new Error("Missing slider hit area");
  Object.assign(frame, {
    getBoundingClientRect: () => new DOMRect(100, 0, 200, 150),
    setPointerCapture: capture,
  });

  expect(fireEvent.pointerDown(frame, { clientX: 150 })).toBe(true);
  fireEvent.pointerMove(frame, { clientX: 175 });
  fireEvent.pointerUp(frame);
  expect(onPositionChange).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();

  expect(fireEvent.pointerDown(hit, { clientX: 210 })).toBe(false);
  fireEvent.pointerMove(frame, { clientX: 250 });
  fireEvent.pointerUp(frame);
  expect(capture).toHaveBeenCalledOnce();
  expect(onPositionChange.mock.calls.flat()).toEqual([0.55, 0.75]);
  expect(handle).toHaveFocus();
});

it("reports the next value in controlled mode and follows external reset", () => {
  const onPositionChange = vi.fn();
  const { rerender } = render(
    <Slider position={0.75} onPositionChange={onPositionChange} />,
  );
  const handle = screen.getByRole("slider");
  fireEvent.keyDown(handle, { key: "Home" });
  expect(onPositionChange).toHaveBeenCalledExactlyOnceWith(0);
  expect(handle).toHaveAttribute("aria-valuenow", "75");
  rerender(<Slider position={0.5} onPositionChange={onPositionChange} />);
  expect(handle).toHaveAttribute("aria-valuenow", "50");
});
