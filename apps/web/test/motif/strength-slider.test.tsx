import "@testing-library/jest-dom/vitest";
import { StrengthSlider } from "@/components/ui/motif/strength-slider";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  [1, [100]],
  [3, [0, 50, 100]],
  [6, [0, 20, 40, 60, 80, 100]],
])(
  "aligns the fill, playhead, ticks and labels for %i options",
  (count, stops) => {
    const options = stops.map(String);
    const props = { options, "aria-label": "思考强度", onChange: vi.fn() };
    const { container, rerender } = render(
      <StrengthSlider {...props} value={options[0]} />,
    );
    const ticks = container.querySelectorAll(
      '[data-slot="strength-ticks"] > span',
    );
    const fill = container.querySelector('[data-slot="strength-fill"]');
    const playhead = container.querySelector('[data-slot="strength-playhead"]');
    const labels = screen.getAllByRole("button");
    expect(ticks).toHaveLength(count);
    expect(labels).toHaveLength(count);
    expect(labels[0]?.parentElement).toHaveClass("relative", "h-4");
    expect(playhead).toHaveClass(
      "-translate-x-1/2",
      "motion-reduce:transition-none",
    );

    stops.forEach((pct, index) => {
      const left = `clamp(4px, ${pct}%, calc(100% - 4px))`;
      rerender(<StrengthSlider {...props} value={String(pct)} />);
      expect(fill).toHaveStyle({ width: `${pct}%` });
      expect(playhead).toHaveStyle({ left });
      expect(ticks[index]).toHaveStyle({ left });
      expect(ticks[index]).toHaveClass("absolute", "-translate-x-1/2");
      expect(labels[index]).toHaveStyle({ left: `${pct}%` });
      expect(labels[index]).toHaveClass("absolute", "whitespace-nowrap");
      if (index === count - 1) {
        expect(labels[index]).toHaveClass("-translate-x-full", "text-right");
      } else if (index === 0) {
        expect(labels[index]).toHaveClass("text-left");
      } else {
        expect(labels[index]).toHaveClass("-translate-x-1/2", "text-center");
      }
    });
  },
);

it("selects discrete levels with arrows, Home, End and label clicks", () => {
  const onChange = vi.fn();
  render(
    <StrengthSlider
      options={["低", "中", "高"]}
      value="中"
      aria-label="思考强度"
      onChange={onChange}
    />,
  );
  const slider = screen.getByRole("slider");
  for (const key of [
    "ArrowRight",
    "ArrowUp",
    "End",
    "ArrowLeft",
    "ArrowDown",
    "Home",
  ])
    fireEvent.keyDown(slider, { key });
  expect(onChange.mock.calls.flat()).toEqual([
    "高",
    "高",
    "高",
    "低",
    "低",
    "低",
  ]);
  onChange.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "高" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith("高");
});

it.each([
  [["0", "50", "100"], 25, 75],
  [["0", "20", "40", "60", "80", "100"], 10, 90],
])(
  "snaps pointer clicks and drags to the nearest of %j",
  (options, firstMidpoint, lastMidpoint) => {
    const onChange = vi.fn();
    vi.stubGlobal("PointerEvent", MouseEvent);
    function ControlledSlider() {
      const [value, setValue] = useState("0");
      return (
        <StrengthSlider
          options={options}
          value={value}
          aria-label="思考强度"
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
      );
    }
    render(<ControlledSlider />);
    const slider = screen.getByRole("slider");
    vi.spyOn(slider, "getBoundingClientRect").mockReturnValue(
      new DOMRect(20, 0, 100, 30),
    );
    fireEvent.pointerDown(slider, { clientX: 20 + firstMidpoint, button: 0 });
    fireEvent.pointerMove(slider, { clientX: 19 + firstMidpoint });
    fireEvent.pointerMove(slider, { clientX: 19 + lastMidpoint });
    fireEvent.pointerMove(slider, { clientX: 20 + lastMidpoint });
    fireEvent.pointerMove(slider, { clientX: 0 });
    fireEvent.pointerUp(slider, { clientX: 140 });
    fireEvent.pointerMove(slider, { clientX: 20 + firstMidpoint });
    expect(onChange.mock.calls.flat()).toEqual([
      options[1],
      "0",
      options[options.length - 2],
      "100",
      "0",
      "100",
    ]);
  },
);

it("draws twelve deterministic motes only at the highest strength with motion enabled", () => {
  const props = {
    options: ["低", "高"],
    "aria-label": "思考强度",
    onChange: vi.fn(),
  };
  const { container, rerender } = render(
    <StrengthSlider {...props} value="高" />,
  );
  expect(
    container.querySelectorAll('[data-slot="strength-mote"]'),
  ).toHaveLength(12);
  rerender(<StrengthSlider {...props} value="低" />);
  expect(container.querySelector('[data-slot="strength-mote"]')).toBeNull();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  rerender(<StrengthSlider {...props} value="高" />);
  expect(container.querySelector('[data-slot="strength-mote"]')).toBeNull();
});
