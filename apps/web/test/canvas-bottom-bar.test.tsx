import "@testing-library/jest-dom/vitest";
import { CanvasBottomBar } from "@/components/canvas-bottom-bar";
import type { ExcalidrawApi } from "@/lib/excalidraw-types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(cleanup);

it("keeps Excalidraw zoom, fit, background and panel actions connected to the shared bottom bar", () => {
  const unsubscribe = vi.fn();
  const api: ExcalidrawApi = {
    addFiles: vi.fn(),
    getAppState: () => ({
      width: 800,
      height: 600,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 2 },
      activeTool: { type: "selection" },
      viewBackgroundColor: "#FFFFFF",
    }),
    getFiles: () => ({}),
    getSceneElements: () => [],
    updateScene: vi.fn(),
    onChange: vi.fn(() => unsubscribe),
    setActiveTool: vi.fn(),
    scrollToContent: vi.fn(),
  };
  const onToggleLayers = vi.fn();
  const onToggleFiles = vi.fn();
  const view = render(
    <CanvasBottomBar
      excalidrawApi={api}
      layersOpen={false}
      filesOpen={false}
      leftPanelOpen={false}
      onToggleLayers={onToggleLayers}
      onToggleFiles={onToggleFiles}
    />,
  );
  expect(screen.getByRole("button", { name: "Zoom level" })).toHaveTextContent(
    "200%",
  );
  fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(api.updateScene).toHaveBeenLastCalledWith({
    appState: { zoom: { value: 2.2 } },
  });
  fireEvent.click(screen.getByRole("button", { name: "Zoom level" }));
  fireEvent.click(screen.getByRole("button", { name: "Fit All" }));
  expect(api.scrollToContent).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Background color" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Set background to #d3f256" }),
  );
  expect(api.updateScene).toHaveBeenLastCalledWith({
    appState: { viewBackgroundColor: "#d3f256" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Layers" }));
  expect(onToggleLayers).toHaveBeenCalledOnce();
  expect(screen.queryByText("画布背景色")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Generated files" }));
  expect(onToggleFiles).toHaveBeenCalledOnce();
  view.unmount();
  expect(unsubscribe).toHaveBeenCalledOnce();
});
