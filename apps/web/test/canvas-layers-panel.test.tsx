import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanvasLayersPanel } from "../src/components/canvas-layers-panel";
import type { ExcalidrawApi } from "../src/lib/excalidraw-types";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup() {
  const api: ExcalidrawApi = {
    addFiles: vi.fn(),
    getFiles: () => ({}),
    getSceneElements: () => [
      {
        id: "image-1",
        type: "image",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        customData: { title: "Company logo" },
      },
    ],
    getAppState: () => ({
      width: 800,
      height: 600,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 },
      activeTool: { type: "selection" },
      selectedElementIds: {},
    }),
    updateScene: vi.fn(),
    onChange: () => vi.fn(),
    setActiveTool: vi.fn(),
    scrollToContent: vi.fn(),
  };
  const result = render(
    <CanvasLayersPanel excalidrawApi={api} open onClose={vi.fn()} />,
  );
  return { ...result, api, user: userEvent.setup() };
}

describe("canvas layers panel", () => {
  it("renders independent buttons without HTML nesting warnings", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const { container, api, user } = setup();
    expect(container.querySelector("button button")).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Lock layer" }));
    await user.click(
      screen.getByRole("button", { name: "Toggle layer visibility" }),
    );
    expect(api.updateScene).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Company logo" }));
    expect(api.updateScene).toHaveBeenCalledWith({
      appState: { selectedElementIds: { "image-1": true } },
    });
  });

  it("keeps layer selection accessible with Enter and Space", async () => {
    const { api, user } = setup();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Company logo" }),
    );
    await user.keyboard("{Enter} ");
    expect(api.updateScene).toHaveBeenCalledTimes(2);
    expect(api.updateScene).toHaveBeenLastCalledWith({
      appState: { selectedElementIds: { "image-1": true } },
    });
  });
});
