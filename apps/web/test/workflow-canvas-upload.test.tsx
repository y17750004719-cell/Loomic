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

function inputCanvas() {
  const detail = canvas();
  detail.content.nodes = [
    {
      id: "input",
      type: "image-input",
      position: { x: 0, y: 0 },
      data: { label: "素材" },
    },
  ];
  detail.content.edges = [];
  return detail;
}
function upload(container: HTMLElement, file: File) {
  const input = container.querySelector('input[type="file"]');
  assert(input);
  fireEvent.change(input, { target: { files: [file] } });
}
async function save() {
  fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
  await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
  return api.saveWorkflowCanvas.mock.calls.at(-1)?.[2];
}

describe("workflow image uploads and references", () => {
  it.each(["image-generator", "video-generator", "image-input"])(
    "leaves an unused %s idle without a media error",
    (type) => {
      const detail = inputCanvas();
      detail.content.nodes[0] = {
        id: "empty",
        type,
        position: { x: 0, y: 0 },
        data: { label: "空节点", status: "idle", outputs: [] },
      };
      const { container } = show(detail);
      const preview = container.querySelector(
        '.workflow-generator-preview[data-empty="true"]',
      );
      expect(preview).toBeInTheDocument();
      expect(preview?.querySelector("[aria-busy]")).toHaveAttribute(
        "aria-busy",
        "false",
      );
      expect(preview?.querySelector("[inert]")).toBeNull();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("places a new first-frame upload before a previously ordered edge and submits that order", async () => {
    const detail = inputCanvas();
    const source = detail.content.nodes[0];
    assert(source);
    source.data.assetId = "connected-frame";
    detail.content.nodes = [
      {
        id: "video",
        type: "video-generator",
        position: { x: 0, y: 0 },
        data: {
          label: "视频",
          prompt: "Animate this",
          model: "video-model",
          resolution: "720p",
          aspectRatio: "16:9",
          duration: 4,
          referenceImageOrder: ["edge:video-edge"],
        },
      },
      source,
    ];
    detail.content.edges = [
      {
        id: "video-edge",
        source: source.id,
        target: "video",
        sourceHandle: "image",
        targetHandle: "image",
      },
    ];
    api.uploadFile.mockResolvedValue({
      asset: { id: "uploaded-frame", mimeType: "image/png" },
    });
    api.createVideoGenerationJob.mockResolvedValue({
      job: { id: "video", status: "queued" },
    });
    const models = [
      {
        id: "video-model",
        displayName: "视频模型",
        description: "",
        provider: "test",
        capabilities: {
          textToVideo: true,
          imageToVideo: true,
          videoToVideo: false,
          audio: false,
        },
        limits: {
          maxDuration: 4,
          allowedDurations: [4],
          maxResolution: "720p" as const,
          maxInputImages: 2,
        },
      },
    ];
    const view = show(detail, models);
    const first = screen.getByRole("button", { name: "首帧" });
    const slot = first.previousElementSibling;
    assert(slot instanceof HTMLInputElement);
    fireEvent.change(slot, {
      target: {
        files: [new File(["image"], "first.png", { type: "image/png" })],
      },
    });
    await screen.findByRole("button", { name: "预览 视频首帧素材" });
    const order = ["slot:first", "edge:video-edge"];
    function expectOrder() {
      const strip = within(screen.getByRole("list", { name: "参考图片" }));
      const items = strip.getAllByRole("listitem");
      expect(items.map((item) => item.dataset.attachmentId)).toEqual(order);
      expect(items[0]).toHaveTextContent("首帧");
      expect(items[1]).toHaveTextContent("尾帧");
    }
    expectOrder();
    const stored = await save();
    expect(stored.nodes[0].data.referenceImageOrder).toEqual(order);
    view.unmount();
    show({ ...detail, content: stored }, models);
    expectOrder();
    fireEvent.click(screen.getByRole("button", { name: "生成视频" }));
    await waitFor(() =>
      expect(api.createVideoGenerationJob).toHaveBeenCalledWith(
        "token",
        expect.objectContaining({
          input_images: ["uploaded-frame", "connected-frame"].map(
            (id) =>
              `data:image/png;base64,${Buffer.from(`http://localhost:3001/assets/${id}`).toString("base64")}`,
          ),
        }),
      ),
    );
  });

  it("opens the toolbar file picker without creating a node when cancelled", () => {
    const detail = canvas();
    detail.content.nodes = [];
    detail.content.edges = [];
    show(detail);
    const input = screen.getByLabelText("上传画布图片");
    const chooseFile = vi.spyOn(input, "click");
    fireEvent.click(screen.getByRole("button", { name: "图片素材" }));
    expect(chooseFile).toHaveBeenCalledOnce();
    expect(flow.props.nodes).toHaveLength(0);
    fireEvent.change(input, { target: { files: [] } });
    expect(flow.props.nodes).toHaveLength(0);
    expect(api.uploadFile).not.toHaveBeenCalled();
    expect(api.saveWorkflowCanvas).not.toHaveBeenCalled();
  });

  it("opens the same picker with shortcut 9 and imports multiple selected images", async () => {
    const detail = canvas();
    detail.content.nodes = [];
    detail.content.edges = [];
    api.uploadFile
      .mockResolvedValueOnce({ asset: { id: "first" } })
      .mockResolvedValueOnce({ asset: { id: "second" } });
    show(detail);
    const input = screen.getByLabelText("上传画布图片");
    const chooseFile = vi.spyOn(input, "click");
    fireEvent.keyDown(window, { key: "9" });
    expect(chooseFile).toHaveBeenCalledOnce();
    expect(flow.props.nodes).toHaveLength(0);
    expect(input).toHaveAttribute("multiple");
    fireEvent.change(input, {
      target: {
        files: [
          new File([new Uint8Array(10 * 1024 * 1024)], "first.png", {
            type: "image/png",
          }),
          new File(["image"], "second.jpg", { type: "image/jpeg" }),
        ],
      },
    });
    await waitFor(() =>
      expect(flow.props.nodes?.map((node) => node.data.assetId)).toEqual([
        "first",
        "second",
      ]),
    );
    expect(api.uploadFile).toHaveBeenCalledTimes(2);
    expect(
      (await save()).nodes.map((node: { type: string }) => node.type),
    ).toEqual(["image-input", "image-input"]);
  });

  it("rejects non-image and oversized files without uploading or changing saved assets", async () => {
    const view = show(inputCanvas());
    expect(
      view.container.querySelector(
        '[data-node-kind="image-input"] .workflow-generator-preview',
      ),
    ).toHaveAttribute("data-empty", "true");
    upload(
      view.container,
      new File(["text"], "notes.txt", { type: "text/plain" }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("请选择图片文件");
    upload(
      view.container,
      new File([new Uint8Array(10 * 1024 * 1024 + 1)], "large.png", {
        type: "image/png",
      }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("图片不能超过 10 MB");
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it("reports upload failures and permits a successful retry", async () => {
    api.uploadFile
      .mockRejectedValueOnce(new Error("Upload unavailable"))
      .mockResolvedValue({ asset: { id: "uploaded" } });
    const view = show(inputCanvas());
    const file = new File(["image"], "input.png", { type: "image/png" });
    upload(view.container, file);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Upload unavailable"),
    );
    expect(screen.getByRole("button", { name: "上传图片" })).toBeEnabled();
    upload(view.container, file);
    await waitFor(() =>
      expect(screen.getByRole("img")).toHaveAttribute("alt", "input.png"),
    );
    expect((await save()).nodes[0].data).toMatchObject({
      assetId: "uploaded",
    });
  });

  it.each([
    { type: "image/jpeg", expected: "image/jpeg" },
    { type: "image/invalid type", expected: undefined },
  ])(
    "replaces old MIME using the valid upload or browser type ($type)",
    async ({ type, expected }) => {
      const detail = inputCanvas();
      assert(detail.content.nodes[0]);
      detail.content.nodes[0].data = {
        label: "素材",
        assetId: "old-png",
        mimeType: "image/png",
      };
      api.uploadFile.mockResolvedValue({
        asset: { id: "replacement", mimeType: "application/octet-stream" },
      });
      const view = show(detail);
      upload(view.container, new File(["image"], "replacement", { type }));
      await screen.findByRole("img", { name: "replacement" });
      const data = (await save()).nodes[0].data;
      expect(data.assetId).toBe("replacement");
      expect(data.mimeType).toBe(expected);
    },
  );

  it("creates and connects a persistent reference node when uploading from the image composer", async () => {
    const detail = canvas();
    detail.content.nodes = detail.content.nodes.slice(0, 1);
    detail.content.edges = [];
    api.uploadFile.mockResolvedValue({
      asset: { id: "reference", mimeType: "image/jpeg; charset=binary" },
    });
    show(detail);
    const composer = document.querySelector(
      '[data-generator-composer="image"]',
    );
    assert(composer instanceof HTMLElement);
    const fileInput = composer.querySelector('input[type="file"]');
    assert(fileInput instanceof HTMLInputElement);
    const chooseFile = vi.spyOn(fileInput, "click");
    fireEvent.click(
      within(composer).getByRole("button", { name: "上传参考图" }),
    );
    expect(chooseFile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "上传图片" }));
    expect(chooseFile).toHaveBeenCalledOnce();
    upload(
      composer,
      new File(["image"], "reference.jpg", { type: "image/png" }),
    );
    await waitFor(() => expect(flow.props.nodes).toHaveLength(2));
    const stored = await save();
    expect(stored.nodes[1].data).toMatchObject({
      assetId: "reference",
      fileName: "reference.jpg",
      mimeType: "image/jpeg",
    });
    expect(stored.edges).toMatchObject([
      { source: stored.nodes[1].id, target: "generator" },
    ]);
    expect(JSON.stringify(stored)).not.toContain("data:image");
  });

  it("connects a canvas image from reference selection mode and exits the mode", async () => {
    const detail = canvas();
    detail.content.nodes.push({
      id: "source",
      type: "image-input",
      position: { x: 800, y: 200 },
      data: {
        label: "图片素材",
        assetId: "canvas-reference",
      },
    });
    detail.content.nodes.push({
      id: "source-generator",
      type: "image-generator",
      position: { x: 1100, y: 200 },
      data: {
        label: "已生成图片",
        outputs: [
          {
            id: "history-output",
            assetId: "generated-reference",
            jobId: "job-history",
            width: 32,
            height: 32,
            mimeType: "image/png",
            createdAt: "2026-11-10T00:00:00Z",
          },
        ],
        currentOutputId: "history-output",
      },
    });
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

    fireEvent.click(
      screen.getByRole("button", { name: "选择画布节点 source" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "选择画布节点 source-generator" }),
    );
    expect(flow.props.edges).toContainEqual(
      expect.objectContaining({ source: "source", target: "generator" }),
    );
    expect(flow.props.edges).toContainEqual(
      expect.objectContaining({
        source: "source-generator",
        target: "generator",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "退出" }));
    expect(screen.queryByText("图片/视频选择模式")).not.toBeInTheDocument();
    const stored = await save();
    expect(stored.edges).toContainEqual(
      expect.objectContaining({ source: "source", target: "generator" }),
    );
    expect(stored.edges).toContainEqual(
      expect.objectContaining({
        source: "source-generator",
        target: "generator",
      }),
    );
  });

  it("ignores an upload finishing after its target node was deleted", async () => {
    let finish!: (value: unknown) => void;
    api.uploadFile.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const view = show(inputCanvas());
    upload(
      view.container,
      new File(["image"], "input.png", { type: "image/png" }),
    );
    act(() => flow.props.onNodesChange?.([{ type: "remove", id: "input" }]));
    await act(async () => finish({ asset: { id: "late" } }));
    expect((await save()).nodes).toEqual([]);
  });

  it("displays uploaded images without the old card controls and restores proportional resizing", async () => {
    const detail = inputCanvas();
    assert(detail.content.nodes[0]);
    detail.content.nodes[0].data = {
      label: "图片素材",
      assetId: "portrait",
      fileName: "portrait.png",
    };
    const view = show(detail);
    const image = await screen.findByRole("img", { name: "portrait.png" });
    Object.defineProperties(image, {
      naturalWidth: { value: 900 },
      naturalHeight: { value: 1600 },
    });
    fireEvent.load(image);
    const frame = view.container.querySelector(
      '[data-node-kind="image-input"]',
    );
    assert(frame);
    expect(frame).toHaveClass("workflow-node-frame");
    expect(frame.querySelector(".workflow-generator-preview")).toHaveAttribute(
      "data-empty",
      "false",
    );
    expect(frame).toHaveStyle({ width: "225px", height: "400px" });
    expect(screen.queryByText("portrait.png")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "更换图片" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "从画布素材选择" }),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector("[data-generator-composer]"),
    ).not.toBeInTheDocument();
    expect(flow.resizer).toHaveBeenCalledWith(
      expect.objectContaining({
        keepAspectRatio: true,
        lineStyle: { borderWidth: 8, borderColor: "transparent" },
        handleStyle: {
          backgroundColor: "transparent",
          border: "1px solid transparent",
          borderRadius: 2,
        },
      }),
    );
    act(() =>
      flow.props.onNodesChange?.([
        {
          id: "input",
          type: "dimensions",
          dimensions: { width: 600, height: 600 },
          setAttributes: true,
        },
      ]),
    );
    expect(frame).toHaveStyle({ width: "337.5px", height: "600px" });
    const stored = await save();
    expect(stored.nodes[0]).toMatchObject({
      width: 337.5,
      height: 600,
      data: { assetId: "portrait", aspectRatio: "900:1600" },
    });
    expect(JSON.stringify(stored)).not.toContain("data:image");
    view.unmount();
    const reopened = show({ ...detail, content: stored, version: 2 });
    expect(
      reopened.container.querySelector('[data-node-kind="image-input"]'),
    ).toHaveStyle({
      width: "337.5px",
      height: "600px",
    });
  });

  it("clears a saved preview error once the same image loads", async () => {
    const detail = inputCanvas();
    assert(detail.content.nodes[0]);
    detail.content.nodes[0].data = {
      label: "图片素材",
      assetId: "portrait",
      fileName: "portrait.png",
      aspectRatio: "9:16",
      error: "图片加载失败，请重新上传。",
    };
    show(detail);
    const image = await screen.findByRole("img", { name: "portrait.png" });
    expect(screen.getByRole("alert")).toHaveTextContent("图片加载失败");
    Object.defineProperties(image, {
      naturalWidth: { value: 900 },
      naturalHeight: { value: 1600 },
    });
    fireEvent.load(image);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const stored = await save();
    expect(stored.nodes[0].data.assetId).toBe("portrait");
    expect(stored.nodes[0].data.error).toBeUndefined();
  });

  it("fits landscape images to their natural ratio and allows retry after a decoding failure", async () => {
    const detail = inputCanvas();
    assert(detail.content.nodes[0]);
    detail.content.nodes[0].data = {
      label: "图片素材",
      assetId: "landscape",
      fileName: "landscape.png",
    };
    const view = show(detail);
    const image = await screen.findByRole("img", { name: "landscape.png" });
    fireEvent.load(image);
    const frame = view.container.querySelector(
      '[data-node-kind="image-input"]',
    );
    expect(frame).toHaveStyle({ width: "400px", height: "400px" });
    Object.defineProperties(image, {
      naturalWidth: { value: 1600 },
      naturalHeight: { value: 900 },
    });
    fireEvent.load(image);
    expect(frame).toHaveStyle({ width: "400px", height: "225px" });
    fireEvent.error(image);
    expect(screen.getByRole("alert")).toHaveTextContent("图片加载失败");
    expect(screen.getByRole("button", { name: "上传图片" })).toBeEnabled();
    api.uploadFile.mockResolvedValue({ asset: { id: "replacement" } });
    upload(
      view.container,
      new File(["image"], "replacement.png", { type: "image/png" }),
    );
    await screen.findByRole("img", { name: "replacement.png" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
