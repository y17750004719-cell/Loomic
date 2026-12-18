import "@testing-library/jest-dom/vitest";
import { CanvasBackgroundPicker } from "@/components/canvas-background-picker";
import { CanvasBottomBarControls } from "@/components/canvas-bottom-bar";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
afterEach(cleanup);
it("updates the displayed color when the theme changes without saving an unchanged default", () => {
  const onApply = vi.fn();
  const props = { open: true, onOpenChange: vi.fn(), onApply };
  const view = render(<CanvasBackgroundPicker color="#FFFFFF" {...props} />);
  const input = screen.getByRole("textbox", { name: "背景色十六进制值" });
  expect(input).toHaveValue("FFFFFF");
  view.rerender(<CanvasBackgroundPicker color="#1A1A1A" {...props} />);
  expect(input).toHaveValue("1A1A1A");
  fireEvent.blur(input);
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "abcdef" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onApply).toHaveBeenCalledExactlyOnceWith("#ABCDEF");
  view.rerender(<CanvasBackgroundPicker color="transparent" {...props} />);
  expect(input).toHaveValue("");
  fireEvent.blur(input);
  expect(onApply).toHaveBeenCalledTimes(1);
});

it("clamps zoom and keeps fit/background callbacks and panel placeholders", () => {
  const onZoomChange = vi.fn();
  const onFitAll = vi.fn();
  const onBackgroundColorChange = vi.fn();
  render(
    <CanvasBottomBarControls
      zoom={2}
      minZoom={0.2}
      maxZoom={2}
      backgroundColor="transparent"
      onZoomChange={onZoomChange}
      onFitAll={onFitAll}
      onBackgroundColorChange={onBackgroundColorChange}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(onZoomChange).toHaveBeenLastCalledWith(2);
  expect(screen.getByRole("button", { name: "Layers" })).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Generated files" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Zoom level" }));
  fireEvent.click(screen.getByRole("button", { name: "Fit All" }));
  expect(onFitAll).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Background color" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Set background to #d3f256" }),
  );
  expect(onBackgroundColorChange).toHaveBeenLastCalledWith("#d3f256");
});
