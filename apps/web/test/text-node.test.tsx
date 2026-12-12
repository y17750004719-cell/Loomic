import "@testing-library/jest-dom/vitest";
import assert from "node:assert/strict";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { workflowCanvasFixture } from "./helpers/workflow-canvas-state";
import { deferred, getApi, getFlow, show } from "./workflow-canvas.fixtures";

const flow = getFlow();

function showText(text = "") {
  show(workflowCanvasFixture({}, { nodes: [], edges: [] }));
  fireEvent.click(screen.getByRole("button", { name: "添加文本" }));
  const node = flow.props.nodes?.[0];
  assert(node);
  if (text) {
    fireEvent.click(screen.getByRole("button", { name: "编辑文本" }));
    const field = screen.getByRole("textbox", { name: "编辑 Markdown 正文" });
    fireEvent.change(field, { target: { value: text } });
    fireEvent.blur(field);
  }
  return node;
}

it("creates a freely resizable text card from the canvas toolbar and blank menu", () => {
  const { id } = showText();
  expect(flow.props.nodes?.[0]).toMatchObject({
    type: "text",
    width: 320,
    height: 220,
    data: { label: "文本", text: "" },
  });
  const card = screen.getByRole("region", { name: id });
  const preview = card.querySelector(".workflow-generator-preview");
  expect(preview).toHaveAttribute("data-empty", "true");
  expect(preview).toHaveClass("rounded-[inherit]!");
  expect(preview?.querySelector("header, svg, button")).toBeNull();
  const placeholder = within(card).getByText(
    "双击输入 Markdown 文本，或在下方使用 AI 生成",
  );
  expect(placeholder).toHaveClass(
    "flex",
    "size-full",
    "items-center",
    "justify-center",
    "text-center",
  );
  expect(card.querySelectorAll(".workflow-handle")).toHaveLength(2);
  expect(card.querySelector('[data-handleid="input"]')).toHaveAttribute(
    "data-handlepos",
    "left",
  );
  expect(card.querySelector('[data-handleid="text"]')).toHaveAttribute(
    "data-handlepos",
    "right",
  );
  expect(flow.resizer).toHaveBeenLastCalledWith(
    expect.objectContaining({
      minWidth: 240,
      minHeight: 140,
      keepAspectRatio: false,
    }),
  );
  const toolbar = screen.getByRole("toolbar", { name: "文本工具" });
  expect(toolbar.parentElement).toHaveClass("z-[25]");
  expect(toolbar.style.transform).toBe("translate(-50%, calc(-100% - 8px))");
  const pane = document.querySelector(".react-flow__pane");
  assert(pane);
  fireEvent.doubleClick(pane, { clientX: 25, clientY: 35 });
  fireEvent.click(screen.getByRole("menuitem", { name: "文本" }));
  expect(flow.props.nodes?.at(-1)).toMatchObject({
    type: "text",
    position: { x: -135, y: -75 },
  });
});

it("uses the centered placeholder for whitespace-only Markdown", () => {
  const { id } = showText(" \n ");
  const card = within(screen.getByRole("region", { name: id }));
  expect(card.getByText(/双击输入 Markdown/)).toHaveClass(
    "items-center",
    "justify-center",
  );
});

it("renders GFM and safe links, and discards raw HTML and unsafe URLs", () => {
  const { id } = showText(
    "# Scene\n\n- [x] done\n\n<script>alert(1)</script>\n\n[bad](javascript:danger) [docs](https://example.com)\n\n![image](https://example.com/track.png)",
  );
  const card = screen.getByRole("region", { name: id });
  expect(
    within(card)
      .getByRole("heading", { name: "Scene" })
      .closest("[data-text-node-content]"),
  ).toHaveClass("nowheel", "overflow-y-auto", "px-4", "py-3");
  expect(within(card).getByRole("checkbox")).toBeChecked();
  expect(
    within(card).queryByRole("link", { name: "bad" }),
  ).not.toBeInTheDocument();
  expect(card.querySelector("script, img")).toBeNull();
  expect(within(card).getByRole("link", { name: "docs" })).toHaveAttribute(
    "rel",
    "noopener noreferrer",
  );
});

it("isolates IME and editing keys, commits Escape and blur, and undoes edits and clear", async () => {
  const { id } = showText("old");
  const card = screen.getByRole("region", { name: id });
  const body = card.querySelector("[data-text-node-content]");
  assert(body);
  fireEvent.doubleClick(body);
  const field = within(card).getByRole("textbox", {
    name: "编辑 Markdown 正文",
  });
  expect(field).toHaveFocus();
  expect(field).toHaveClass(
    "nodrag",
    "nopan",
    "nowheel",
    "nokey",
    "px-4",
    "py-3",
  );
  expect(
    screen.queryByRole("toolbar", { name: "文本工具" }),
  ).not.toBeInTheDocument();
  const canvasKey = vi.fn();
  window.addEventListener("keydown", canvasKey);
  try {
    fireEvent.compositionStart(field);
    fireEvent.change(field, { target: { value: "# 你好" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field).toBeInTheDocument();
    fireEvent.compositionEnd(field);
    fireEvent.keyDown(field, { key: "Escape", keyCode: 229 });
    expect(field).toBeInTheDocument();
    for (const key of ["Backspace", "Delete", "t", "v", "h"])
      fireEvent.keyDown(field, { key });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(canvasKey).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("keydown", canvasKey);
  }
  expect(
    within(card).getByRole("heading", { name: "你好" }),
  ).toBeInTheDocument();
  const clipboard = vi.fn().mockResolvedValue(undefined);
  const originalClipboard = Object.getOwnPropertyDescriptor(
    navigator,
    "clipboard",
  );
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: clipboard },
  });
  try {
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "复制全文" })),
    );
    expect(clipboard).toHaveBeenCalledWith("# 你好");
    expect(screen.getByRole("button", { name: "已复制" })).toBeEnabled();
  } finally {
    if (originalClipboard)
      Object.defineProperty(navigator, "clipboard", originalClipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
  fireEvent.click(screen.getByRole("button", { name: "清空文本" }));
  expect(within(card).getByText(/双击输入 Markdown/)).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "z", metaKey: true });
  expect(
    within(card).getByRole("heading", { name: "你好" }),
  ).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "z", metaKey: true });
  expect(within(card).getByText("old")).toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: "t" });
  expect(flow.props.nodes).toHaveLength(2);
});

it("shows an unselected generation failure and clears it on a successful retry", async () => {
  const api = getApi();
  show(
    workflowCanvasFixture(
      {},
      {
        nodes: [
          {
            id: "draft",
            type: "text",
            position: { x: 0, y: 0 },
            data: { label: "Draft", text: "Existing draft" },
          },
        ],
        edges: [],
      },
    ),
    [],
    { chatModels: [{ id: "model", name: "Writer", provider: "test" }] },
  );
  act(() =>
    flow.props.onNodesChange?.([
      { id: "draft", type: "select", selected: true },
    ]),
  );
  const result = deferred<{ text: string }>();
  api.generateCanvasText.mockReturnValueOnce(result.promise);
  fireEvent.click(screen.getByRole("button", { name: "生成文本" }));
  act(() =>
    flow.props.onNodesChange?.([
      { id: "draft", type: "select", selected: false },
    ]),
  );
  const region = screen.getByRole("region", { name: "draft" });
  const card = within(region);
  const overlay = card.getByRole("status", { name: "生成状态" }).parentElement;
  expect(overlay).toHaveTextContent("生成中");
  expect(overlay).toHaveClass("pointer-events-none", "absolute", "inset-0");
  expect(card.getByText("Existing draft").closest("[inert]")).toBeNull();
  await act(async () => result.reject(new Error("模型出错")));
  expect(card.queryByRole("status")).toBeNull();
  const error = card.getByRole("alert");
  expect(error).toHaveTextContent("模型出错");
  expect(error).toHaveClass("absolute", "top-3");
  expect(card.getByText("Existing draft")).toBeInTheDocument();
  act(() =>
    flow.props.onNodesChange?.([
      { id: "draft", type: "select", selected: true },
    ]),
  );
  api.generateCanvasText.mockResolvedValueOnce({ text: "Finished draft" });
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "重试文本生成" })),
  );
  act(() =>
    flow.props.onNodesChange?.([
      { id: "draft", type: "select", selected: false },
    ]),
  );
  expect(card.queryByRole("alert")).toBeNull();
  expect(card.getByText("Finished draft")).toBeInTheDocument();
  expect(card.queryByText("Draft")).toBeNull();
  expect(flow.props.nodes?.[0]?.data.label).toBe("Draft");
});

it("clears the active text edit across external deletion, undo and canvas remount", () => {
  const canvas = workflowCanvasFixture(
    {},
    {
      nodes: ["draft", "other"].map((id) => ({
        id,
        type: "text",
        position: { x: 0, y: 0 },
        data: { label: id, text: id },
      })),
      edges: [],
    },
  );
  const view = show(canvas);
  const enter = (id: string) => {
    act(() =>
      flow.props.onNodesChange?.([{ id, type: "select", selected: true }]),
    );
    const card = screen.getByRole("region", { name: id });
    const body = card.querySelector("[data-text-node-content]");
    assert(body);
    fireEvent.doubleClick(body);
    expect(
      within(card).getByRole("textbox", { name: "编辑 Markdown 正文" }),
    ).toHaveFocus();
  };
  enter("draft");
  act(() => flow.props.onNodesChange?.([{ id: "draft", type: "remove" }]));
  fireEvent.keyDown(window, { key: "z", metaKey: true });
  expect(screen.getByRole("region", { name: "draft" })).toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: "编辑 Markdown 正文" }),
  ).toBeNull();
  act(() =>
    flow.props.onNodesChange?.([
      { id: "draft", type: "select", selected: false },
    ]),
  );
  enter("other");
  view.unmount();
  show(canvas);
  expect(
    screen.queryByRole("textbox", { name: "编辑 Markdown 正文" }),
  ).toBeNull();
  enter("draft");
});
