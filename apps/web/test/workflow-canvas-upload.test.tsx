import "@testing-library/jest-dom/vitest";
import assert from "node:assert/strict";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
  it("rejects non-image and oversized files without uploading or changing saved assets", async () => {
    const view = show(inputCanvas());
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

  it("creates and connects a persistent reference node when uploading from the image composer", async () => {
    const detail = canvas();
    detail.content.nodes = detail.content.nodes.slice(0, 1);
    detail.content.edges = [];
    api.uploadFile.mockResolvedValue({ asset: { id: "reference" } });
    show(detail);
    const composer = document.querySelector(
      '[data-generator-composer="image"]',
    );
    assert(composer instanceof HTMLElement);
    upload(
      composer,
      new File(["image"], "reference.png", { type: "image/png" }),
    );
    await waitFor(() => expect(flow.props.nodes).toHaveLength(2));
    const stored = await save();
    expect(stored.nodes[1].data).toMatchObject({
      assetId: "reference",
      fileName: "reference.png",
    });
    expect(stored.edges).toMatchObject([
      { source: stored.nodes[1].id, target: "generator" },
    ]);
    expect(JSON.stringify(stored)).not.toContain("data:image");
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

  it("reuses a generated history asset and persists only its ID", async () => {
    const detail = canvas();
    detail.content.nodes.push({
      id: "input",
      type: "image-input",
      position: { x: 800, y: 0 },
      data: { label: "素材" },
    });
    show(detail);
    fireEvent.change(screen.getByRole("combobox", { name: "从画布素材选择" }), {
      target: { value: "asset-one" },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("img", { name: "生成结果 1" }),
      ).toBeInTheDocument(),
    );
    const stored = await save();
    expect(stored.nodes[2].data).toMatchObject({
      assetId: "asset-one",
      fileName: "生成结果 1",
    });
    expect(JSON.stringify(stored)).not.toContain("data:image");
  });
});
