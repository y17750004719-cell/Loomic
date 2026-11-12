import "@testing-library/jest-dom/vitest";
import { CanvasBottomBarControls } from "@/components/canvas-bottom-bar";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
afterEach(cleanup);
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
