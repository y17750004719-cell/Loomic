import "@testing-library/jest-dom/vitest";
import assert from "node:assert/strict";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { canvas, getApi, getFlow, show } from "./workflow-canvas.fixtures";
const api = getApi();
const flow = getFlow();

function emptyCanvas() {
  const detail = canvas();
  detail.content.nodes = [];
  detail.content.edges = [];
  return detail;
}

describe("workflow editing and persistence", () => {
  it("highlights only the current interaction mode while creation buttons remain actions", () => {
    show(emptyCanvas());
    const selection = screen.getByRole("button", { name: "选择 (V)" });
    const hand = screen.getByRole("button", { name: "拖拽画布 (H)" });
    expect(screen.getAllByRole("button", { pressed: true })).toEqual([
      selection,
    ]);

    fireEvent.click(hand);
    expect(screen.getAllByRole("button", { pressed: true })).toEqual([hand]);
    expect(flow.props.nodesDraggable).toBe(false);

    for (const name of ["图片生成", "视频生成"]) {
      const button = screen.getByRole("button", { name });
      fireEvent.click(button);
      expect(button).not.toHaveAttribute("aria-pressed");
      expect(screen.getAllByRole("button", { pressed: true })).toEqual([
        selection,
      ]);
    }
    expect(flow.props.nodes).toHaveLength(2);
    expect(flow.props.nodesDraggable).toBe(true);
    act(() =>
      flow.props.onNodesChange?.(
        (flow.props.nodes ?? []).map((node) => ({
          type: "select" as const,
          id: node.id,
          selected: true,
        })),
      ),
    );
    expect(screen.getAllByRole("button", { pressed: true })).toEqual([
      selection,
    ]);
    expect(
      screen.getByRole("button", { name: "图片素材" }),
    ).not.toHaveAttribute("aria-pressed");
  });

  it("uses the shared bottom bar with disabled panel placeholders and working zoom actions", () => {
    show(emptyCanvas());
    expect(screen.getByRole("button", { name: "Layers" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Generated files" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(flow.zoomTo).toHaveBeenLastCalledWith(1.1, { duration: 180 });
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(flow.zoomTo).toHaveBeenLastCalledWith(1 / 1.1, { duration: 180 });
    fireEvent.click(screen.getByRole("button", { name: "Zoom level" }));
    fireEvent.click(screen.getByRole("button", { name: "50%" }));
    expect(flow.zoomTo).toHaveBeenLastCalledWith(0.5, { duration: 180 });
    expect(screen.queryByText("Fit All")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zoom level" }));
    fireEvent.click(screen.getByRole("button", { name: "Fit All" }));
    expect(flow.fitView).toHaveBeenCalledWith(
      expect.objectContaining({ padding: expect.any(Object) }),
    );
  });

  it("saves the chosen background and restores it when reopening the workflow", async () => {
    const detail = emptyCanvas();
    const view = show(detail);
    fireEvent.click(screen.getByRole("button", { name: "Background color" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Set background to #d3f256" }),
    );
    expect(flow.props.style?.backgroundColor).toBe("#d3f256");
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    const stored = api.saveWorkflowCanvas.mock.calls.at(-1)?.[2];
    expect(stored.backgroundColor).toBe("#d3f256");
    view.unmount();
    show({ ...detail, content: stored, version: 2 });
    expect(flow.props.style?.backgroundColor).toBe("#d3f256");
    expect(screen.getByText("已保存")).toBeInTheDocument();
  });

  it("opens an empty canvas without fetching jobs or writing unchanged content", () => {
    show(emptyCanvas());
    expect(flow.props.nodes).toEqual([]);
    expect(screen.getByText("已保存")).toBeInTheDocument();
    expect(api.fetchJob).not.toHaveBeenCalled();
    expect(api.fetchWorkflowCanvas).not.toHaveBeenCalled();
    expect(api.saveWorkflowCanvas).not.toHaveBeenCalled();
  });

  it("adds generation and preview nodes, selects the latest and saves after 1.5 seconds of inactivity", async () => {
    vi.useFakeTimers();
    show(emptyCanvas());
    for (const name of ["图片生成", "视频生成", "图片预览"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(api.saveWorkflowCanvas).not.toHaveBeenCalled();
    }
    const nodes = flow.props.nodes;
    expect(nodes?.map((node) => node.type)).toEqual([
      "image-generator",
      "video-generator",
      "image-preview",
    ]);
    expect(
      nodes?.filter((node) => node.selected).map((node) => node.type),
    ).toEqual(["image-preview"]);
    await act(() => vi.advanceTimersByTimeAsync(499));
    expect(api.saveWorkflowCanvas).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(1);
    expect(api.saveWorkflowCanvas.mock.calls[0]?.[2].nodes).toHaveLength(3);
  });

  it("accepts image connections, rejects preview sources, duplicates and cycles", async () => {
    const detail = emptyCanvas();
    detail.content.nodes = [
      {
        id: "input",
        type: "image-input",
        position: { x: 0, y: 0 },
        data: { label: "素材" },
      },
      {
        id: "generate",
        type: "image-generator",
        position: { x: 400, y: 0 },
        data: { label: "生成" },
      },
      {
        id: "preview",
        type: "image-preview",
        position: { x: 800, y: 0 },
        data: { label: "预览" },
      },
    ];
    show(detail);
    const connection = {
      source: "input",
      target: "generate",
      sourceHandle: "image",
      targetHandle: "image",
    };
    expect(flow.props.isValidConnection?.(connection)).toBe(true);
    act(() => flow.props.onConnect?.(connection));
    expect(flow.props.edges).toHaveLength(1);
    expect(flow.props.isValidConnection?.(connection)).toBe(false);
    act(() => flow.props.onConnect?.(connection));
    expect(flow.props.edges).toHaveLength(1);
    const invalid = { ...connection, source: "preview" };
    expect(flow.props.isValidConnection?.(invalid)).toBe(false);
    act(() => flow.props.onConnect?.(invalid));
    expect(flow.props.edges).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(api.saveWorkflowCanvas).toHaveBeenCalled());
    expect(api.saveWorkflowCanvas.mock.calls[0]?.[2].edges).toHaveLength(1);
  });

  it("exits canvas reference selection with Escape even while the prompt has focus", () => {
    const detail = emptyCanvas();
    detail.content.nodes = [
      {
        id: "input",
        type: "image-input",
        position: { x: 0, y: 0 },
        data: { label: "素材", assetId: "asset-input" },
      },
      {
        id: "generator",
        type: "image-generator",
        position: { x: 400, y: 0 },
        data: { label: "生成", outputs: [] },
      },
    ];
    show(detail);
    const composer = document.querySelector(
      '[data-generator-composer="image"]',
    );
    assert(composer instanceof HTMLElement);
    fireEvent.click(
      within(composer).getByRole("button", { name: "上传参考图" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "从画布选择" }));
    expect(screen.getByText("图片/视频选择模式")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByPlaceholderText("今天我们要创作什么"), {
      key: "Escape",
    });
    expect(screen.queryByText("图片/视频选择模式")).not.toBeInTheDocument();
    expect(flow.props.elementsSelectable).toBe(true);
    expect(flow.props.selectionMode).toBe("partial");
  });

  it("shows scissors only on a line click, follows the click position and disconnects persisted data", async () => {
    show();
    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: "preview" })).getByRole(
          "img",
        ),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", { name: "删除连线" }),
    ).not.toBeInTheDocument();
    flow.screenToFlowPosition.mockReturnValue({ x: 150, y: 25 });
    const clickEdge = (clientX: number, clientY: number) => {
      const edge = flow.props.edges?.[0];
      assert(edge);
      act(() => {
        flow.props.onEdgesChange?.([
          { type: "select", id: edge.id, selected: true },
        ]);
        flow.props.onEdgeClick?.(
          { clientX, clientY } as React.MouseEvent,
          edge,
        );
      });
    };
    clickEdge(400, 200);
    const scissors = screen.getByRole("button", { name: "删除连线" });
    expect(flow.screenToFlowPosition).toHaveBeenLastCalledWith({
      x: 400,
      y: 200,
    });
    expect(scissors.style.transform).toContain("translate(150px, 25px)");
    expect(flow.deleteElements).not.toHaveBeenCalled();
    flow.screenToFlowPosition.mockReturnValue({ x: 180, y: 40 });
    clickEdge(460, 230);
    expect(scissors.style.transform).toContain("translate(180px, 40px)");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("button", { name: "删除连线" }),
    ).not.toBeInTheDocument();
    expect(flow.props.edges).toHaveLength(1);
    clickEdge(460, 230);
    fireEvent.click(screen.getByRole("button", { name: "删除连线" }));
    expect(flow.deleteElements).toHaveBeenCalledWith({
      edges: [{ id: "edge" }],
    });
    expect(flow.props.edges).toEqual([]);
    expect(screen.getByText("连接图片节点以预览")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "删除连线" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(api.saveWorkflowCanvas).toHaveBeenCalled());
    expect(api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].edges).toEqual([]);
  });

  it("does not send disconnected inputs when a generation is waiting for its initial save", async () => {
    const detail = emptyCanvas();
    detail.content.nodes = [
      {
        id: "input",
        type: "image-input",
        position: { x: 0, y: 0 },
        data: {
          label: "素材",
          assetId: "input-asset",
        },
      },
      {
        id: "generator",
        type: "image-generator",
        position: { x: 400, y: 0 },
        data: { label: "生成", prompt: "draw a penguin", outputs: [] },
      },
    ];
    detail.content.edges = [
      { id: "input-edge", source: "input", target: "generator" },
    ];
    api.createImageGenerationJob.mockResolvedValue({
      job: { id: "new-job", status: "queued" },
    });
    api.fetchJob.mockResolvedValue({
      job: { id: "new-job", status: "queued" },
    });
    let finishSave!: () => void;
    api.saveWorkflowCanvas.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSave = () => resolve({ version: 2 });
        }),
    );
    show(detail);
    fireEvent.click(screen.getByRole("button", { name: "生成图片" }));
    await waitFor(() => expect(api.saveWorkflowCanvas).toHaveBeenCalled());
    act(() =>
      flow.props.onEdgesChange?.([{ type: "remove", id: "input-edge" }]),
    );
    await act(async () => finishSave());
    await waitFor(() =>
      expect(api.createImageGenerationJob).toHaveBeenCalled(),
    );
    expect(api.createImageGenerationJob.mock.calls[0]?.[1]).not.toHaveProperty(
      "input_images",
    );
  });

  it("serializes saves in order, uses the new version, and keeps edits made during a save", async () => {
    const detail = emptyCanvas();
    let finish!: (value: { version: number }) => void;
    api.saveWorkflowCanvas.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    show(detail);
    fireEvent.click(screen.getByRole("button", { name: "图片预览" }));
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() =>
      expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(1),
    );
    fireEvent.click(screen.getByRole("button", { name: "图片预览" }));
    await act(async () => finish({ version: 2 }));
    expect(screen.getByText("未保存")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    expect(api.saveWorkflowCanvas.mock.calls[1]?.[3]).toBe(2);
    expect(api.saveWorkflowCanvas.mock.calls[1]?.[2].nodes).toHaveLength(2);
  });

  it("keeps edits and shows a conflict error until a successful manual retry", async () => {
    api.saveWorkflowCanvas.mockRejectedValueOnce(new Error("画布版本冲突"));
    show(emptyCanvas());
    fireEvent.click(screen.getByRole("button", { name: "图片预览" }));
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() =>
      expect(screen.getByText("保存失败")).toBeInTheDocument(),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("画布版本冲突");
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
  });

  it("saves deleted nodes and the last viewport after moving the canvas", async () => {
    show();
    assert(flow.props.onMoveEnd);
    act(() => {
      flow.props.onNodesChange?.([{ type: "remove", id: "generator" }]);
      flow.props.onEdgesChange?.([{ type: "remove", id: "edge" }]);
      flow.props.onMoveEnd?.(null, { x: 99, y: 20, zoom: 0.5 });
    });
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(api.saveWorkflowCanvas).toHaveBeenCalled());
    const stored = api.saveWorkflowCanvas.mock.calls.at(-1)?.[2];
    expect(stored.nodes.map((node: { id: string }) => node.id)).toEqual([
      "preview",
    ]);
    expect(stored.edges).toEqual([]);
    expect(stored.viewport).toEqual({ x: 99, y: 20, zoom: 0.5 });
  });

  it("rebases a 409 caused by an Agent append and saves local moves without losing the result", async () => {
    const detail = canvas();
    const result = {
      id: "agent-background-job",
      type: "image-generator" as const,
      position: { x: 900, y: 0 },
      data: {
        label: "Agent result",
        origin: "agent" as const,
        outputs: [
          {
            id: "result",
            assetId: "new-asset",
            mimeType: "image/png",
            width: 32,
            height: 32,
            createdAt: "2026-11-11T00:00:00Z",
            jobId: "background-job",
          },
        ],
      },
    };
    api.fetchWorkflowCanvas.mockResolvedValue({
      canvas: {
        ...detail,
        version: 2,
        content: {
          ...detail.content,
          nodes: [...detail.content.nodes, result],
        },
      },
    });
    api.saveWorkflowCanvas
      .mockRejectedValueOnce(
        Object.assign(new Error("conflict"), {
          code: "canvas_version_conflict",
        }),
      )
      .mockResolvedValueOnce({ version: 3 });
    show(detail);
    act(() =>
      flow.props.onNodesChange?.([
        { type: "position", id: "generator", position: { x: 70, y: 90 } },
      ]),
    );
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(2);
    const saved = api.saveWorkflowCanvas.mock.calls[1];
    expect(saved?.[3]).toBe(2);
    expect(saved?.[2].nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "generator",
          position: { x: 70, y: 90 },
        }),
        expect.objectContaining({ id: result.id }),
      ]),
    );
  });

  it("undoes and redoes edits, clears redo on a new edit and leaves text-field shortcuts alone", async () => {
    show();
    act(() =>
      flow.props.onNodesChange?.([
        { type: "position", id: "generator", position: { x: 70, y: 90 } },
      ]),
    );
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(
      flow.props.nodes?.find((node) => node.id === "generator")?.position,
    ).toEqual({ x: 0, y: 0 });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(
      flow.props.nodes?.find((node) => node.id === "generator")?.position,
    ).toEqual({ x: 70, y: 90 });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    const prompt = screen.getByRole("textbox", { name: "提示词" });
    fireEvent.change(prompt, { target: { value: "new idea" } });
    fireEvent.keyDown(prompt, { key: "z", ctrlKey: true });
    expect(
      flow.props.nodes?.find((node) => node.id === "generator")?.data.prompt,
    ).toBe("new idea");
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(
      flow.props.nodes?.find((node) => node.id === "generator")?.position,
    ).toEqual({ x: 0, y: 0 });
    expect(
      flow.props.nodes?.find((node) => node.id === "generator")?.data.prompt,
    ).toBe("new idea");
  });
});
