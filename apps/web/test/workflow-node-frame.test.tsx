import assert from "node:assert/strict";
import type { CanvasNodeUi } from "@loomic/addon-sdk";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type ReactElement, type ReactNode, useState } from "react";
import { expect, it, vi } from "vitest";
import {
  canvas,
  getApi,
  getFlow,
  hasRunningHub,
  show,
} from "./workflow-canvas.fixtures";

vi.mock("@/providers/addon-nodes", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/providers/addon-nodes")>();
  return {
    ...actual,
    addonNodes: [
      ...actual.addonNodes,
      {
        type: "framed-fixture",
        manifest: { id: "framed-fixture" },
        canvasFrame: true,
        descriptor: {
          ports: ["a", "b"].map((input) => ({
            input,
            kind: "image",
            required: true,
          })),
        },
        component: function Fixture({
          canvasUi: { InputRow },
        }: {
          canvasUi: CanvasNodeUi<ReactNode, ReactElement>;
        }) {
          const [ids, setIds] = useState(["a", "b"]);
          return (
            <div>
              <button type="button" onClick={() => setIds(["b", "a"])}>
                换序
              </button>
              {[...ids, "undeclared"].map((id) => (
                <InputRow key={id} portId={id} label={`端口 ${id}`}>
                  <span>{`内容 ${id}`}</span>
                </InputRow>
              ))}
            </div>
          );
        },
      },
      {
        type: "legacy-fixture",
        manifest: { id: "legacy-fixture" },
        component: ({ canvasUi }: { canvasUi?: unknown }) => (
          <span>{canvasUi ? "收到新属性" : "原插件内容"}</span>
        ),
      },
    ],
  };
});

it("supplies the same frame to an opted-in plugin and remeasures reordered ports", async () => {
  const detail = canvas();
  const [framed, legacy] = detail.content.nodes;
  assert(framed && legacy);
  framed.type = "framed-fixture";
  legacy.type = "legacy-fixture";
  detail.content.edges = [];
  show(detail);

  const frame = screen.getByText("内容 a").closest(".workflow-node-frame");
  assert(frame);
  expect(screen.getByText("内容 undeclared")).toBeInTheDocument();
  expect(screen.queryByTitle("端口 undeclared")).not.toBeInTheDocument();
  expect(
    screen.getByText("原插件内容").closest(".workflow-node-frame"),
  ).toBeNull();

  const ids = () =>
    Array.from(frame.querySelectorAll("[data-handleid]"), (port) =>
      port.getAttribute("data-handleid"),
    );
  expect(ids()).toEqual(["a", "b"]);
  getFlow().updateNodeInternals.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "换序" }));
  expect(ids()).toEqual(["b", "a"]);
  await waitFor(() =>
    expect(getFlow().updateNodeInternals).toHaveBeenCalledWith(framed.id),
  );
});

it.skipIf(!hasRunningHub)(
  "allows wiring a RunningHub output before it has a result",
  () => {
    const detail = canvas();
    const node = detail.content.nodes[0];
    assert(node);
    node.type = "runninghub-workflow";
    node.data = { label: "工作流" };
    show(detail);
    expect(screen.getByTitle("输出图片")).toHaveAttribute(
      "data-connectable-start",
      "true",
    );
  },
);

it.skipIf(!hasRunningHub)(
  "saves and reopens the same RunningHub port IDs and keeps the image anchor when the result is video",
  async () => {
    const detail = canvas();
    const [node, preview] = detail.content.nodes;
    assert(node && preview && node.data.outputs?.[1]);
    node.type = "runninghub-workflow";
    node.data.currentOutputId = "one";
    node.data.outputs[1].mimeType = "video/mp4";
    const fields = ["first", "second"].map((slotId) => ({
      slotId,
      nodeId: slotId,
      fieldName: "image",
      classType: "LoadImage",
      label: "同名图片字段",
      kind: "image",
      required: true,
    }));
    Object.assign(node.data, {
      definitionId: "workflow-1",
      revision: 1,
      workflowFields: fields,
    });
    for (const { slotId } of fields) {
      detail.content.nodes.push({
        id: slotId,
        type: "image-input",
        position: { x: -400, y: 0 },
        data: { label: slotId },
      });
      detail.content.edges.push({
        id: `edge-${slotId}`,
        source: slotId,
        target: node.id,
        sourceHandle: "image",
        targetHandle: slotId,
      });
    }
    const view = show(detail);
    const region = screen.getByRole("region", { name: node.id });
    expect(within(region).getByTitle("输入图片")).toHaveAttribute(
      "data-connectable-start",
      "true",
    );
    expect(
      Array.from(
        region.querySelectorAll(
          '[data-handlepos="left"][data-connectable-start="false"]',
        ),
        (port) => port.getAttribute("data-handleid"),
      ),
    ).toEqual(["first", "second"]);
    expect(
      screen.getAllByRole("button", { name: "同名图片字段" }),
    ).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    const api = getApi();
    await waitFor(() => expect(api.saveWorkflowCanvas).toHaveBeenCalled());
    const saved = api.saveWorkflowCanvas.mock.calls.at(-1)?.[2];
    expect(saved.edges).toEqual(detail.content.edges);
    expect(saved.nodes[0].data).toMatchObject({
      definitionId: "workflow-1",
      revision: 1,
      workflowFields: fields,
    });
    view.unmount();
    show({ ...detail, content: saved, version: 2 });
    const anchor = screen
      .getByRole("region", { name: node.id })
      .querySelector('[data-handlepos="right"]');
    expect(anchor).toHaveAttribute("data-handleid", "image");
    expect(anchor).toHaveAttribute("data-connectable-start", "true");
    vi.stubGlobal(
      "URL",
      class extends URL {
        static createObjectURL = () => "blob:fixture-video";
        static revokeObjectURL = () => {};
      },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "选择第 2 个生成结果" }),
    );
    await waitFor(() =>
      expect(anchor).toHaveAttribute("data-connectable-start", "false"),
    );
    expect(anchor).toBeInTheDocument();
    expect(getFlow().props.edges?.map((edge) => edge.id)).toEqual(
      detail.content.edges.map((edge) => edge.id),
    );
  },
);

it.skipIf(!hasRunningHub)(
  "assigns connections from one visible image port to stable, named positions",
  () => {
    const detail = canvas();
    const node = detail.content.nodes[0];
    assert(node);
    node.type = "runninghub-workflow";
    node.data.workflowFields = ["主体图", "背景图"].map((label, index) => ({
      slotId: `image-${index}`,
      nodeId: String(index),
      fieldName: "image",
      classType: "LoadImage",
      label,
      kind: "image",
      required: true,
    }));
    detail.content.edges = [];
    detail.content.nodes.push(
      {
        id: "source-a",
        type: "image-input",
        position: { x: -400, y: 0 },
        data: { label: "人物" },
      },
      {
        id: "source-b",
        type: "image-input",
        position: { x: -400, y: 200 },
        data: { label: "风景" },
      },
    );
    show(detail);
    const targetHandle = screen
      .getByTitle("输入图片")
      .getAttribute("data-handleid");
    const connect = (source: string) =>
      act(() =>
        getFlow().props.onConnect?.({
          source,
          target: node.id,
          sourceHandle: "image",
          targetHandle,
        }),
      );
    connect("source-b");
    expect(getFlow().props.edges).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "背景图" }));
    connect("source-a");
    expect(
      getFlow().props.edges?.map(({ source, targetHandle }) => [
        source,
        targetHandle,
      ]),
    ).toEqual([
      ["source-b", "image-1"],
      ["source-a", "image-0"],
    ]);
  },
);
