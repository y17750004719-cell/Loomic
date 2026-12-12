import "@testing-library/jest-dom/vitest";
import assert from "node:assert/strict";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { workflowCanvasFixture } from "./helpers/workflow-canvas-state";
import { deferred, getApi, getFlow, show } from "./workflow-canvas.fixtures";

const api = getApi();
const flow = getFlow();
const chatModels = [
  { id: "relay/chat:writer", name: "Writer", provider: "relay" },
  { id: "relay/chat:editor", name: "Editor", provider: "relay" },
];

function showComposer({
  withReferences = true,
  text = "Existing draft",
  models = chatModels,
  openProviderSettings = vi.fn().mockResolvedValue(undefined),
} = {}) {
  const view = show(
    workflowCanvasFixture(
      {},
      {
        nodes: [
          {
            id: "text",
            type: "text",
            position: { x: -260, y: 80 },
            width: 320,
            height: 220,
            data: {
              label: "Draft",
              text,
              model: "stale",
              referenceTextOrder: ["edge:second", "edge:first"],
            },
          },
          ...(withReferences
            ? [
                {
                  id: "first",
                  type: "text",
                  position: { x: 0, y: 0 },
                  data: { label: "Style", text: "Precise" },
                },
                {
                  id: "second",
                  type: "text",
                  position: { x: 0, y: 0 },
                  data: { label: "Brief", text: "Sunrise" },
                },
                {
                  id: "image",
                  type: "image-input",
                  position: { x: 0, y: 0 },
                  data: { label: "Image", assetId: "test-image" },
                },
              ]
            : []),
        ],
        edges: withReferences
          ? [
              {
                id: "first",
                source: "first",
                target: "text",
                sourceHandle: "text",
                targetHandle: "input",
              },
              {
                id: "second",
                source: "second",
                target: "text",
                sourceHandle: "text",
                targetHandle: "input",
              },
              {
                id: "image",
                source: "image",
                target: "text",
                sourceHandle: "image",
                targetHandle: "input",
              },
            ]
          : [],
      },
    ),
    [],
    {
      chatModels: models,
      defaultChatModel: models[1]?.id,
      openProviderSettings,
    },
  );
  act(() =>
    flow.props.onNodesChange?.([
      { id: "text", type: "select", selected: true },
    ]),
  );
  return view;
}

it("uses the directory default, sends ordered context, and replaces the draft in one undo step", async () => {
  showComposer();
  api.generateCanvasText.mockResolvedValue({ text: "# New result" });
  expect(
    screen.getByRole("button", { name: "文本生成模型" }),
  ).toHaveTextContent("Editor");
  expect(
    screen
      .getByRole("textbox", { name: "提示词" })
      .closest("[data-generator-composer]"),
  ).toHaveStyle({
    left: "-100px",
    top: "308px",
    transform: "translateX(-50%)",
  });
  const field = screen.getByRole("textbox", { name: "提示词" });
  fireEvent.change(field, { target: { value: "Revise" } });
  await act(async () => fireEvent.keyDown(field, { key: "Enter" }));
  expect(api.generateCanvasText).toHaveBeenCalledWith(
    "token",
    {
      model: "relay/chat:editor",
      instruction: "Revise",
      currentText: "Existing draft",
      upstreamTexts: [
        { label: "Brief", text: "Sunrise" },
        { label: "Style", text: "Precise" },
      ],
      inputImageAssetIds: ["test-image"],
    },
    expect.any(AbortSignal),
  );
  expect(
    screen.getByRole("heading", { name: "New result" }),
  ).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "z", metaKey: true });
  expect(screen.getByText("Existing draft")).toBeInTheDocument();
  expect(field).toHaveValue("Revise");
  expect(flow.props.edges).toHaveLength(3);
});

it("accepts C1, cancels and ignores delayed responses across retries", async () => {
  showComposer();
  let stale: (value: { text: string }) => void = () => {};
  api.generateCanvasText.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        stale = resolve;
      }),
  );
  fireEvent.click(screen.getByRole("button", { name: "生成文本" }));
  expect(api.generateCanvasText.mock.calls[0]?.[1]).toMatchObject({
    instruction: "",
  });
  fireEvent.click(screen.getByRole("button", { name: "取消文本生成" }));
  expect(api.generateCanvasText.mock.calls[0]?.[2].aborted).toBe(true);
  api.generateCanvasText.mockRejectedValueOnce(
    new Error("Failed at https://provider.example/path sk-sample-key"),
  );
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "生成文本" })),
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "[上游接口] [密钥已隐藏]",
  );
  expect(screen.getByText("Existing draft")).toBeInTheDocument();
  api.generateCanvasText.mockResolvedValueOnce({ text: "Fresh draft" });
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "重试文本生成" })),
  );
  await act(async () => stale({ text: "Late draft" }));
  expect(screen.getByText("Fresh draft")).toBeInTheDocument();
  expect(screen.queryByText("Late draft")).not.toBeInTheDocument();
  expect(flow.props.edges).toHaveLength(3);
});

it("requires an instruction when the node and its upstream inputs are empty", () => {
  showComposer({ withReferences: false, text: "" });
  expect(screen.getByRole("button", { name: "生成文本" })).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "提示词" }), {
    target: { value: "Generate a first draft" },
  });
  expect(screen.getByRole("button", { name: "生成文本" })).toBeEnabled();
});

it("uploads through the text reference menu, reports progress and connects an undoable image node", async () => {
  showComposer();
  const composer = screen
    .getByRole("textbox", { name: "提示词" })
    .closest("[data-generator-composer]");
  assert(composer instanceof HTMLElement);
  const input = composer.querySelector('input[type="file"]');
  assert(input instanceof HTMLInputElement);
  const chooseFile = vi.spyOn(input, "click");
  const file = new File(["image"], "reference.png", { type: "image/png" });
  fireEvent.click(screen.getByRole("button", { name: "上传文本参考图" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "上传图片" }));
  expect(chooseFile).toHaveBeenCalledOnce();
  fireEvent.change(input, { target: { files: [] } });
  expect(api.uploadFile).not.toHaveBeenCalled();

  fireEvent.change(input, {
    target: { files: [new File(["bad"], "wrong.txt", { type: "text/plain" })] },
  });
  expect(within(composer).getByRole("alert")).toHaveTextContent(
    "请选择图片文件",
  );
  api.uploadFile.mockRejectedValueOnce(new Error("模拟上传失败"));
  await act(async () => fireEvent.change(input, { target: { files: [file] } }));
  expect(within(composer).getByRole("alert")).toHaveTextContent("模拟上传失败");
  expect(flow.props.edges).toHaveLength(3);

  const upload = deferred<{
    asset: { id: string; mimeType: string };
  }>();
  api.uploadFile.mockReturnValueOnce(upload.promise);
  const originalData = flow.props.nodes?.find(({ id }) => id === "text")?.data;
  fireEvent.change(input, { target: { files: [file] } });
  expect(api.uploadFile).toHaveBeenLastCalledWith(
    "token",
    file,
    expect.any(String),
    expect.any(String),
  );
  expect(within(composer).getByRole("status")).toHaveTextContent("图片上传中");
  expect(within(composer).queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: "生成文本" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "上传文本参考图" })).toBeDisabled();
  expect(api.generateCanvasText).not.toHaveBeenCalled();
  await act(async () =>
    upload.resolve({ asset: { id: "uploaded", mimeType: "image/png" } }),
  );

  const image = flow.props.nodes?.find(
    ({ data }) => data.assetId === "uploaded",
  );
  assert(image);
  expect(image).toMatchObject({
    type: "image-input",
    position: { x: -600, y: 200 },
    data: {
      assetId: "uploaded",
      fileName: "reference.png",
      mimeType: "image/png",
    },
  });
  expect(flow.props.edges).toHaveLength(4);
  expect(flow.props.edges).toContainEqual(
    expect.objectContaining({
      source: image.id,
      target: "text",
      sourceHandle: "image",
      targetHandle: "input",
    }),
  );
  expect(flow.props.nodes?.find(({ id }) => id === "text")?.data).toEqual({
    ...originalData,
    uploading: false,
    error: undefined,
  });
  expect(within(composer).queryByRole("status")).toBeNull();
  expect(
    within(composer).getByRole("list", { name: "参考图片" }).children,
  ).toHaveLength(2);
  fireEvent.keyDown(window, { key: "z", metaKey: true });
  expect(flow.props.nodes?.some(({ id }) => id === image.id)).toBe(false);
  expect(flow.props.edges).toHaveLength(3);
  fireEvent.keyDown(window, { key: "z", metaKey: true, shiftKey: true });
  expect(flow.props.edges).toHaveLength(4);
  api.generateCanvasText.mockResolvedValueOnce({ text: "New draft" });
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "生成文本" })),
  );
  expect(api.generateCanvasText.mock.calls[0]?.[1].inputImageAssetIds).toEqual([
    "test-image",
    "uploaded",
  ]);
});

it("selects a canvas image from the text menu and clears upload errors when generation starts", async () => {
  showComposer();
  act(() => flow.props.onEdgesChange?.([{ id: "image", type: "remove" }]));
  fireEvent.click(screen.getByRole("button", { name: "上传文本参考图" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "从画布选择" }));
  fireEvent.click(screen.getByRole("button", { name: "选择画布节点 image" }));
  expect(flow.props.edges).toContainEqual(
    expect.objectContaining({
      source: "image",
      target: "text",
      targetHandle: "input",
    }),
  );
  expect(api.uploadFile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "退出" }));
  const input = document.querySelector(
    '[data-generator-composer="text"] input[type="file"]',
  );
  assert(input);
  fireEvent.change(input, {
    target: { files: [new File(["bad"], "wrong.txt", { type: "text/plain" })] },
  });
  expect(screen.getByText(/请选择图片文件/)).toBeInTheDocument();
  api.generateCanvasText.mockResolvedValueOnce({ text: "Done" });
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "生成文本" })),
  );
  expect(screen.queryByText(/请选择图片文件/)).toBeNull();
});

it("discards a reference upload that completes after its text node is deleted", async () => {
  showComposer({ withReferences: false });
  const input = document.querySelector(
    '[data-generator-composer="text"] input[type="file"]',
  );
  assert(input);
  const upload = deferred<{ asset: { id: string } }>();
  api.uploadFile.mockReturnValueOnce(upload.promise);
  fireEvent.change(input, {
    target: { files: [new File(["image"], "last.png", { type: "image/png" })] },
  });
  act(() => flow.props.onNodesChange?.([{ id: "text", type: "remove" }]));
  await act(async () => upload.resolve({ asset: { id: "late" } }));
  expect(flow.props.nodes).toHaveLength(0);
  expect(flow.props.edges).toHaveLength(0);
});

it("enforces the eight-image limit independently of incoming text", async () => {
  showComposer();
  const input = document.querySelector(
    '[data-generator-composer="text"] input[type="file"]',
  );
  assert(input);
  const file = new File(["image"], "reference.png", { type: "image/png" });
  for (let index = 1; index <= 7; index++) {
    expect(
      screen.getByRole("button", { name: "上传文本参考图" }),
    ).toBeEnabled();
    api.uploadFile.mockResolvedValueOnce({ asset: { id: `added-${index}` } });
    await act(async () =>
      fireEvent.change(input, { target: { files: [file] } }),
    );
  }
  expect(screen.getByRole("list", { name: "参考图片" }).children).toHaveLength(
    8,
  );
  expect(screen.getByRole("list", { name: "参考文本" }).children).toHaveLength(
    2,
  );
  expect(screen.getByRole("button", { name: "上传文本参考图" })).toBeDisabled();
  fireEvent.change(input, { target: { files: [file] } });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "最多可以连接 8 张参考图片",
  );
  expect(api.uploadFile).toHaveBeenCalledTimes(7);
});

it("guides users to provider settings when there are no chat models", () => {
  const openProviderSettings = vi.fn().mockResolvedValue(undefined);
  showComposer({ models: [], openProviderSettings });
  expect(screen.getByText("没有可用的对话模型")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "生成文本" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "供应商设置" }));
  expect(openProviderSettings).toHaveBeenCalledOnce();
});
