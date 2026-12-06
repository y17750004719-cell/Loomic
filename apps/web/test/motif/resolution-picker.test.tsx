import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
import {
  ResolutionPicker,
  SegmentedPlatePicker,
} from "@/components/ui/motif/resolution-picker";

it("skips auto in the density scale and keeps unsupported resolutions disabled", () => {
  const onChange = vi.fn();
  const options = [
    "1K",
    "2K",
    { value: "4K", label: "4K", disabled: true, title: "当前模型不支持 4K" },
    { value: "auto", label: "自动", showDot: false },
  ];
  const { rerender, container } = render(
    <fieldset aria-label="图像参数">
      <ResolutionPicker
        aria-label="分辨率"
        options={options}
        value="1K"
        onChange={onChange}
      />
    </fieldset>,
  );
  expect(screen.getByRole("group", { name: "分辨率" })).toHaveClass("min-w-0");
  expect(container.querySelector("fieldset fieldset")).toBeNull();
  const buttons = screen.getAllByRole("button");
  expect(
    buttons.map((button) => button.querySelectorAll("circle").length),
  ).toEqual([4, 9, 16, 0]);
  expect(buttons[2]).toBeDisabled();
  expect(buttons[2]).toHaveAttribute("title", "当前模型不支持 4K");
  if (buttons[2]) fireEvent.click(buttons[2]);
  expect(onChange).not.toHaveBeenCalled();
  rerender(
    <SegmentedPlatePicker options={options} value="2K" onChange={onChange} />,
  );
  expect(container.querySelectorAll("circle")).toHaveLength(0);
  expect(container.querySelector('[data-slot="selection-plate"]')).toHaveStyle({
    transform: "translateX(calc(1 * (100% + 0.25rem)))",
  });
});
