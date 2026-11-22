import "@testing-library/jest-dom/vitest";
import assert from "node:assert/strict";
import {
  act,
  createEvent,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { canvas, getApi, getFlow, show } from "./workflow-canvas.fixtures";

const api = getApi();
const flow = getFlow();

function emptyCanvas() {
  const detail = canvas();
  detail.content.nodes = [];
  detail.content.edges = [];
  return detail;
}

function pasteImages(target: HTMLElement, files: File[], useFileList = false) {
  const event = createEvent.paste(target, {
    clipboardData: {
      items: useFileList
        ? []
        : files.map((file) => ({
            kind: "file",
            type: file.type,
            getAsFile: () => file,
          })),
      files,
    },
  });
  fireEvent(target, event);
  return event;
}

describe("workflow canvas image paste", () => {
  it("focuses the canvas on a blank click and uploads a pasted image through the saved graph", async () => {
    api.uploadFile.mockResolvedValue({ asset: { id: "pasted" } });
    show(emptyCanvas());
    const target = screen.getByRole("region", { name: "工作流画布" });
    act(() => flow.props.onPaneClick?.({} as React.MouseEvent));
    expect(target).toHaveFocus();
    const file = new File(["image"], "pasted.png", { type: "image/png" });
    expect(pasteImages(target, [file]).defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(flow.props.nodes?.[0]?.data.assetId).toBe("pasted"),
    );
    expect(api.uploadFile).toHaveBeenCalledWith(
      "token",
      file,
      "project-1",
      "canvas-1",
    );
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    expect(api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].nodes).toMatchObject([
      {
        type: "image-input",
        data: { assetId: "pasted", fileName: "pasted.png" },
      },
    ]);
  });

  it("imports every pasted image and supports a clipboard FileList", async () => {
    api.uploadFile
      .mockResolvedValueOnce({ asset: { id: "first" } })
      .mockResolvedValueOnce({ asset: { id: "second" } });
    show(emptyCanvas());
    pasteImages(
      screen.getByRole("region", { name: "工作流画布" }),
      [
        new File([new Uint8Array(10 * 1024 * 1024)], "first.png", {
          type: "image/png",
        }),
        new File(["image"], "second.jpg", { type: "image/jpeg" }),
      ],
      true,
    );
    await waitFor(() =>
      expect(flow.props.nodes?.map((node) => node.data.assetId)).toEqual([
        "first",
        "second",
      ]),
    );
    expect(api.uploadFile).toHaveBeenCalledTimes(2);
  });

  it("ignores plain text and non-image clipboard files", () => {
    show(emptyCanvas());
    const target = screen.getByRole("region", { name: "工作流画布" });
    const text = createEvent.paste(target, {
      clipboardData: {
        items: [{ kind: "string", type: "text/plain" }],
        files: [],
        getData: () => "plain text",
      },
    });
    fireEvent(target, text);
    expect(text.defaultPrevented).toBe(false);
    expect(
      pasteImages(target, [
        new File(["text"], "notes.txt", { type: "text/plain" }),
      ]).defaultPrevented,
    ).toBe(false);
    expect(flow.props.nodes).toHaveLength(0);
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it("keeps input, menu, dialog, and generation composer pastes out of the canvas", () => {
    const view = show();
    const target = screen.getByRole("region", { name: "工作流画布" });
    const image = new File(["image"], "input.png", { type: "image/png" });
    const prompt = screen.getByRole("textbox", { name: "提示词" });
    expect(pasteImages(prompt, [image]).defaultPrevented).toBe(false);
    for (const markup of [
      "<input />",
      "<textarea></textarea>",
      '<div contenteditable="true"><span>editor</span></div>',
      '<div role="dialog"><button>dialog</button></div>',
      '<div role="menu"><button>menu</button></div>',
    ]) {
      const holder = document.createElement("div");
      holder.innerHTML = markup;
      const control = holder.firstElementChild;
      assert(control instanceof HTMLElement);
      target.append(control);
      const leaf = control.firstElementChild ?? control;
      assert(leaf instanceof HTMLElement);
      expect(pasteImages(leaf, [image]).defaultPrevented).toBe(false);
      control.remove();
    }
    const chatInput = document.createElement("textarea");
    chatInput.setAttribute("aria-label", "聊天输入");
    view.container.append(chatInput);
    expect(pasteImages(chatInput, [image]).defaultPrevented).toBe(false);
    expect(flow.props.nodes).toHaveLength(2);
    expect(api.uploadFile).not.toHaveBeenCalled();
  });

  it("rejects empty and oversized images before creating a node", () => {
    show(emptyCanvas());
    const target = screen.getByRole("region", { name: "工作流画布" });
    pasteImages(target, [new File([], "empty.png", { type: "image/png" })]);
    expect(screen.getByRole("alert")).toHaveTextContent("图片文件无效");
    pasteImages(target, [
      new File([new Uint8Array(10 * 1024 * 1024 + 1)], "large.png", {
        type: "image/png",
      }),
    ]);
    expect(screen.getByRole("alert")).toHaveTextContent("图片不能超过 10 MB");
    expect(flow.props.nodes).toHaveLength(0);
    expect(api.uploadFile).not.toHaveBeenCalled();
  });
});
