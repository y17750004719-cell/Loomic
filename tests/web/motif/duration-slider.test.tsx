import "@testing-library/jest-dom/vitest";
import { DurationSlider } from "@/components/ui/motif/duration-slider";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(cleanup);

const options = [4, 5, 6, 8];

function pointer(slider: HTMLElement, type: string, x = 0) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x });
  Object.defineProperty(event, "pointerId", { value: 1 });
  fireEvent(slider, event);
}

it("snaps an uneven array at true time positions and commits the live HUD value once on release", () => {
  const onCommit = vi.fn();
  const { container } = render(
    <DurationSlider
      aria-label="Duration"
      options={[8, 5, 6, 4, 5]}
      value={4}
      onCommit={onCommit}
    />,
  );
  const slider = screen.getByRole("slider", { name: "Duration" });
  slider.getBoundingClientRect = () => DOMRect.fromRect({ x: 10, width: 100 });
  const hud = container.querySelector('[data-slot="duration-hud"]');
  const ticks = [...container.querySelectorAll('[data-slot="duration-tick"]')];
  expect(ticks).toHaveLength(2);
  expect(ticks[0]).toHaveStyle({ left: "25%" });
  expect(ticks[1]).toHaveStyle({ left: "50%" });
  expect(hud).toHaveClass("opacity-0");
  fireEvent.mouseEnter(slider);
  expect(hud).toHaveClass("opacity-100");
  fireEvent.mouseLeave(slider);
  pointer(slider, "pointerdown", 35);
  expect(slider).toHaveAttribute("aria-valuenow", "5");
  expect(hud).toHaveTextContent("5s");
  expect(hud).toHaveClass("opacity-100");
  pointer(slider, "pointermove", 83);
  expect(slider).toHaveAttribute("aria-valuenow", "6");
  pointer(slider, "pointermove", 88);
  expect(hud).toHaveTextContent("8s");
  expect(onCommit).not.toHaveBeenCalled();
  pointer(slider, "pointerup", 88);
  pointer(slider, "lostpointercapture");
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(8);
});

it("commits once on pointer cancellation and skips an unchanged pointer value", () => {
  const onCommit = vi.fn();
  render(<DurationSlider options={options} value={4} onCommit={onCommit} />);
  const slider = screen.getByRole("slider");
  slider.getBoundingClientRect = () => DOMRect.fromRect({ width: 100 });
  pointer(slider, "pointerdown");
  pointer(slider, "pointerup");
  expect(onCommit).not.toHaveBeenCalled();
  pointer(slider, "pointerdown", 50);
  pointer(slider, "pointercancel");
  pointer(slider, "pointerup");
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(6);
});

it("steps to adjacent legal values with arrows and jumps to the endpoints with Home and End", () => {
  const onCommit = vi.fn();
  function Controlled() {
    const [value, setValue] = useState(6);
    return (
      <DurationSlider
        options={options}
        value={value}
        onCommit={(next) => {
          setValue(next);
          onCommit(next);
        }}
      />
    );
  }
  render(<Controlled />);
  const slider = screen.getByRole("slider");
  for (const [key, next] of [
    ["ArrowRight", 8],
    ["ArrowLeft", 6],
    ["ArrowDown", 5],
    ["ArrowUp", 6],
    ["Home", 4],
    ["End", 8],
  ] as const) {
    expect(fireEvent.keyDown(slider, { key })).toBe(false);
    expect(onCommit).toHaveBeenLastCalledWith(next);
    expect(slider).toHaveAttribute("aria-valuenow", String(next));
  }
  expect(onCommit).toHaveBeenCalledTimes(6);
});

it("thins a 35-stop track with a two-stop stride", () => {
  const { container } = render(
    <DurationSlider
      options={Array.from({ length: 35 }, (_, index) => index + 4)}
      value={10}
      onCommit={vi.fn()}
    />,
  );
  const ticks = [...container.querySelectorAll('[data-slot="duration-tick"]')];
  expect(ticks).toHaveLength(17);
  expect(ticks[0]).toHaveStyle({ left: `${(1 / 34) * 100}%` });
  expect(ticks[1]).toHaveStyle({ left: `${(3 / 34) * 100}%` });
});

it.each([
  [4, ["Home", "ArrowLeft", "ArrowDown"]],
  [8, ["End", "ArrowRight", "ArrowUp"]],
] as const)(
  "does not commit again at the %s-second endpoint",
  (value, keys) => {
    const onCommit = vi.fn();
    render(
      <DurationSlider options={[4, 8]} value={value} onCommit={onCommit} />,
    );
    const slider = screen.getByRole("slider");
    for (const key of keys) fireEvent.keyDown(slider, { key });
    expect(onCommit).not.toHaveBeenCalled();
  },
);

it("supports min, max, and step when discrete options are omitted", () => {
  const onCommit = vi.fn();
  render(
    <DurationSlider
      min={15}
      max={60}
      step={15}
      value={30}
      onCommit={onCommit}
    />,
  );
  const slider = screen.getByRole("slider");
  expect(slider).toHaveAttribute("aria-valuemin", "15");
  expect(slider).toHaveAttribute("aria-valuemax", "60");
  fireEvent.keyDown(slider, { key: "ArrowRight" });
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(45);
});

it("draws a single option at 100% with matching ARIA endpoints and no interaction", () => {
  const onCommit = vi.fn();
  const { container } = render(
    <DurationSlider options={[5]} value={5} onCommit={onCommit} />,
  );
  const slider = screen.getByRole("slider");
  expect(slider).toHaveAttribute("aria-valuemin", "5");
  expect(slider).toHaveAttribute("aria-valuemax", "5");
  expect(slider).toHaveAttribute("aria-valuenow", "5");
  expect(slider).toHaveAttribute("aria-disabled", "true");
  expect(
    container.querySelector('[data-slot="duration-playhead"]'),
  ).toHaveStyle({ left: "clamp(2px, 100%, calc(100% - 2px))" });
  expect(container.querySelector('[data-slot="duration-tick"]')).toBeNull();
  pointer(slider, "pointerdown");
  pointer(slider, "pointerup");
  fireEvent.keyDown(slider, { key: "End" });
  expect(onCommit).not.toHaveBeenCalled();
});

it("blocks pointer and keyboard input while disabled and follows external value changes", () => {
  const onCommit = vi.fn();
  const { rerender } = render(
    <DurationSlider disabled options={options} value={4} onCommit={onCommit} />,
  );
  const slider = screen.getByRole("slider");
  expect(slider).toHaveAttribute("aria-disabled", "true");
  expect(slider).toHaveAttribute("tabindex", "-1");
  slider.getBoundingClientRect = () => DOMRect.fromRect({ width: 100 });
  pointer(slider, "pointerdown", 100);
  pointer(slider, "pointerup", 100);
  fireEvent.keyDown(slider, { key: "End" });
  expect(onCommit).not.toHaveBeenCalled();
  expect(slider).toHaveAttribute("aria-valuenow", "4");
  rerender(
    <DurationSlider disabled options={options} value={8} onCommit={onCommit} />,
  );
  expect(slider).toHaveAttribute("aria-valuenow", "8");
});
