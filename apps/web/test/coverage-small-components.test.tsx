// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AgentSection } from "@/components/agent-section";
import { CanvasPopover } from "@/components/canvas-popover";
import { EditableProjectName } from "@/components/editable-project-name";

const updateProject = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-api", () => ({ updateProject }));

function item<T>(items: T[], index: number): T {
  const value = items[index];
  if (!value) throw new Error(`Missing test item at index ${index}`);
  return value;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("small settings and canvas surfaces", () => {
  it("saves, resets, and falls back for editable project names", async () => {
    updateProject.mockResolvedValue(undefined);
    render(
      <EditableProjectName
        accessToken="token"
        projectId="project-1"
        initialName="Original"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Original" }));
    const input = screen.getByDisplayValue("Original");
    fireEvent.change(input, { target: { value: " Renamed " } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(updateProject).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Renamed" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Renamed" }));
    const resetInput = screen.getByDisplayValue("Renamed");
    fireEvent.change(resetInput, { target: { value: "Changed" } });
    fireEvent.keyDown(resetInput, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Renamed" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Renamed" }));
    const blankInput = screen.getByDisplayValue("Renamed");
    fireEvent.change(blankInput, { target: { value: "   " } });
    fireEvent.blur(blankInput);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Untitled" }),
      ).toBeInTheDocument(),
    );
  });

  it("handles agent model loading and save feedback", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const fetchModels = vi.fn().mockResolvedValue({
      models: [
        { id: "model-a", name: "Model A", provider: "test" },
        { id: "model-b", name: "Model B", provider: "test" },
      ],
    });
    render(
      <AgentSection
        defaultModel="missing"
        fetchModels={fetchModels}
        onSave={onSave}
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox")).toBeInTheDocument(),
    );
    expect(screen.getAllByRole("button", { name: "Save" })[0]).toBeDisabled();
    expect(screen.getByText(/默认模型不可用/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "model-b" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("model-b"));
    expect(screen.getByText("Agent settings updated.")).toBeInTheDocument();
    expect(screen.queryByText(/默认模型不可用/)).not.toBeInTheDocument();

    const failingSave = vi.fn().mockRejectedValue(new Error("nope"));
    render(
      <AgentSection
        defaultModel="model-a"
        fetchModels={fetchModels}
        onSave={failingSave}
      />,
    );
    await waitFor(() =>
      expect(screen.getAllByRole("combobox")).toHaveLength(2),
    );
    fireEvent.change(item(screen.getAllByRole("combobox"), 1), {
      target: { value: "model-b" },
    });
    fireEvent.click(item(screen.getAllByRole("button", { name: "Save" }), 1));
    await waitFor(() =>
      expect(screen.getByText(/Failed to update settings/)).toBeInTheDocument(),
    );
  });

  it("positions a popover and closes it from escape or outside clicks", () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
      bottom: 40,
      height: 20,
      left: 12,
      right: 112,
      top: 20,
      width: 100,
      x: 12,
      y: 20,
      toJSON: () => ({}),
    });
    const ref = { current: trigger };
    const onClose = vi.fn();
    const { rerender } = render(
      <CanvasPopover open triggerRef={ref} onClose={onClose}>
        <span>Popover content</span>
      </CanvasPopover>,
    );
    expect(screen.getByText("Popover content")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.pointerDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(2);
    rerender(
      <CanvasPopover open={false} triggerRef={ref} onClose={onClose}>
        <span>Popover content</span>
      </CanvasPopover>,
    );
    expect(screen.queryByText("Popover content")).not.toBeInTheDocument();
    trigger.remove();
  });
});
