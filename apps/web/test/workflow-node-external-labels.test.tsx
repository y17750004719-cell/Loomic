import "@testing-library/jest-dom/vitest";
import {
  WORKFLOW_NODE_LABEL_GAP,
  WORKFLOW_NODE_LABEL_HEIGHT,
  WORKFLOW_NODE_LABEL_OFFSET,
  WorkflowNodeLabel,
  workflowToolbarAnchorTop,
} from "@/components/workflow/nodes/workflow-node-label";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

describe("workflow external node labels", () => {
  it("scales the toolbar anchor with the label and preserves the resize gap", () => {
    expect(WORKFLOW_NODE_LABEL_HEIGHT).toBe(20);
    expect(WORKFLOW_NODE_LABEL_GAP).toBe(8);
    expect(WORKFLOW_NODE_LABEL_OFFSET).toBe(28);
    expect(workflowToolbarAnchorTop(100, 0.2)).toBe(88);
    expect(workflowToolbarAnchorTop(100, 0.5)).toBe(82);
    expect(workflowToolbarAnchorTop(100, 1)).toBe(72);
    expect(workflowToolbarAnchorTop(100, 1.5)).toBe(58);
  });

  it("renders minimal text and counts without a decorative surface", () => {
    render(<WorkflowNodeLabel icon={<i />} label="图层" count={4} />);
    const label = screen
      .getByText("图层")
      .closest("[data-node-external-label]");
    expect(label?.textContent).toBe("图层4");
    expect(label?.classList.contains("workflow-node-external-label")).toBe(
      true,
    );
    expect(label?.classList.contains("pointer-events-none")).toBe(true);
    expect(label?.classList.contains("bg-card")).toBe(false);
    expect(label?.classList.contains("rounded-md")).toBe(false);
    expect(label?.classList.contains("border")).toBe(false);
    expect(label?.classList.contains("shadow-card")).toBe(false);
  });

  it("keeps the layer label button interactive for clearing selection", () => {
    const onClick = vi.fn();
    render(
      <WorkflowNodeLabel
        icon={<i />}
        label="图层"
        count={3}
        interactive
        className="nodrag nopan"
        onClick={onClick}
      />,
    );
    const button = screen.getByRole("button", { name: "图层 3" });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(button.classList.contains("nodrag")).toBe(true);
    expect(button.classList.contains("nopan")).toBe(true);
    expect(button.classList.contains("pointer-events-auto")).toBe(true);
  });

  it("renders an accessible icon fallback without requiring plugin packages", () => {
    render(
      <WorkflowNodeLabel
        icon={<span aria-hidden="true">Puzzle</span>}
        label="RunningHub"
      />,
    );
    expect(screen.getByText("RunningHub")).toBeTruthy();
    expect(screen.getByText("Puzzle").getAttribute("aria-hidden")).toBe("true");
  });
});
