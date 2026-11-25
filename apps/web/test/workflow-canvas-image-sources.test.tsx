import type { ImageModelInfo } from "@/lib/server-api";
import { imageActionAdapters } from "@/providers/addons";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  canvas,
  getApi,
  hasRunningHub,
  show,
} from "./workflow-canvas.fixtures";

const api = getApi();
const model: ImageModelInfo = {
  id: "relay/images:edit",
  model: "edit",
  providerId: "relay",
  connectionId: "images",
  displayName: "Fixture Edit",
  provider: "relay",
  description: "fixture",
  imageCapabilities: {
    regionEdit: "mask",
    transparentBackground: true,
    outputFormats: ["png"],
    qualities: [],
    resolutions: [],
    inputModes: ["image-to-image"],
    maxOutputs: 1,
  },
};
const binding = {
  type: "model",
  connectionId: `${model.providerId}/${model.connectionId}`,
  modelId: model.model,
} as const;
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
});
afterEach(() => vi.restoreAllMocks());

async function selectBinding(detail = canvas()) {
  show(detail, [], { imageModels: [model] });
  fireEvent.click(button("图片工具设置"));
  fireEvent.click(button("工具来源"));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByRole("combobox", { name: /^来源/ }), {
    target: { value: "model" },
  });
  const field = dialog.getByRole("combobox", { name: /^模型/ });
  fireEvent.change(field, { target: { value: model.id } });
  expect(field).toHaveValue(model.id);
  const save = async () => {
    const submit = button("保存绑定");
    expect(submit).toBeEnabled();
    await act(async () => {
      fireEvent.click(submit);
    });
  };
  return { dialog, field, save };
}

it("acknowledges a bound and cleared canvas source only after each PUT", async () => {
  const { dialog, save } = await selectBinding();
  let ack!: () => void;
  api.saveWorkflowCanvas.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        ack = () => resolve({ version: 2 });
      }),
  );
  await save();
  expect(api.saveWorkflowCanvas.mock.calls[0]?.[2].actions).toEqual({
    cutout: binding,
  });
  expect(dialog.queryByText("已保存绑定")).toBeNull();
  expect(dialog.queryByText(/已覆盖/)).toBeNull();
  await act(async () => ack());
  expect(dialog.getByText("已保存绑定")).toBeVisible();
  expect(dialog.getByText(/抠图.*已覆盖/)).toBeVisible();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 1600)));
  expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(1);
  api.saveWorkflowCanvas.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        ack = () => resolve({ version: 3 });
      }),
  );
  await act(async () => {
    fireEvent.click(button("跟随全局默认"));
  });
  expect(api.saveWorkflowCanvas.mock.calls[1]?.[2].actions).toBeUndefined();
  expect(dialog.getByText(/抠图.*已覆盖/)).toBeVisible();
  await act(async () => ack());
  expect(dialog.getByText("已恢复跟随全局默认")).toBeVisible();
  expect(dialog.queryByText(/已覆盖/)).toBeNull();
});

it("keeps both bindings when a second action is saved before the first PUT finishes", async () => {
  const { dialog, save } = await selectBinding();
  let ack!: () => void;
  api.saveWorkflowCanvas.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        ack = () => resolve({ version: 2 });
      }),
  );
  await save();
  fireEvent.click(button("擦除"));
  fireEvent.change(dialog.getByRole("combobox", { name: /^来源/ }), {
    target: { value: "model" },
  });
  fireEvent.change(dialog.getByRole("combobox", { name: /^模型/ }), {
    target: { value: model.id },
  });
  await save();
  expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(1);
  await act(async () => ack());
  await waitFor(() => expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(2));
  expect(api.saveWorkflowCanvas.mock.calls[1]?.[3]).toBe(2);
  expect(api.saveWorkflowCanvas.mock.calls[1]?.[2].actions).toEqual({
    cutout: binding,
    erase: binding,
  });
});

it("preserves an unsaved binding after a failed PUT and accepts a manual retry", async () => {
  const { dialog, field, save } = await selectBinding();
  api.saveWorkflowCanvas.mockRejectedValueOnce(new Error("测试保存失败"));
  await save();
  expect(await dialog.findByText("测试保存失败")).toBeVisible();
  expect(dialog.queryByText("已保存绑定")).toBeNull();
  expect(dialog.queryByText(/已覆盖/)).toBeNull();
  expect(field).toHaveValue(model.id);
  await save();
  expect(await dialog.findByText("已保存绑定")).toBeVisible();
  expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(2);
});

it.each([true, false])(
  "retries only a mergeable canvas version conflict (mergeable: %s)",
  async (mergeable) => {
    const detail = canvas();
    const { dialog, field, save } = await selectBinding(detail);
    const agentNode = {
      id: "agent-result",
      type: "image-generator",
      position: { x: 500, y: 60 },
      data: {
        label: "Agent Result",
        origin: "agent",
        outputs: [
          {
            id: "result",
            assetId: "asset",
            mimeType: "image/png",
            width: 32,
            height: 32,
            createdAt: "2026-11-11T00:00:00Z",
            jobId: "result",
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
          ...(mergeable
            ? { nodes: [...detail.content.nodes, agentNode] }
            : { actions: { cutout: { ...binding, modelId: "other" } } }),
        },
      },
    });
    api.saveWorkflowCanvas.mockRejectedValueOnce(
      Object.assign(new Error("conflict"), { code: "canvas_version_conflict" }),
    );
    await save();
    if (mergeable) {
      await dialog.findByText("已保存绑定");
      const retry = api.saveWorkflowCanvas.mock.calls[1];
      expect(retry?.[3]).toBe(2);
      expect(retry?.[2].actions).toEqual({ cutout: binding });
      expect(retry?.[2].nodes).toContainEqual(
        expect.objectContaining({ id: agentNode.id }),
      );
    } else {
      await waitFor(() => expect(dialog.getByText(/冲突/)).toBeVisible());
      expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(1);
      expect(field).toHaveValue(model.id);
      expect(dialog.queryByText(/已覆盖/)).toBeNull();
    }
  },
);

it("reopens layout and action settings on the page requested by each entry", async () => {
  show(canvas(), [], { imageModels: [model] });
  const close = () => fireEvent.click(button("完成"));
  fireEvent.click(button("图片工具设置"));
  fireEvent.click(button("工具来源"));
  close();
  fireEvent.click(button("图片工具设置"));
  expect(screen.queryByRole("combobox", { name: /^来源/ })).toBeNull();
  close();
  fireEvent.click(button("抠图"));
  fireEvent.click(button("擦除"));
  const select = screen.getByRole("combobox", { name: /^来源/ });
  fireEvent.change(select, { target: { value: "model" } });
  close();
  fireEvent.click(button("抠图"));
  expect(screen.getByRole("combobox", { name: /^来源/ })).toHaveValue("");
});

it.skipIf(!hasRunningHub).each(["addon", "model"] as const)(
  "keeps the editor open while switching and submits only the latest %s source",
  async (target) => {
    const adapter = imageActionAdapters.find(
      ({ sourceType }) => sourceType === "runninghub",
    );
    expect(adapter).toBeDefined();
    if (!adapter) throw new Error("RunningHub fixture is unavailable");
    const source = (revision: number) => ({
      type: "runninghub",
      definitionId: "definition",
      revision,
    });
    const newSubmit = vi.fn().mockResolvedValue("job");
    const oldSubmit = vi.fn();
    const prepare = vi.spyOn(adapter, "prepare");
    type Prepared = Awaited<ReturnType<typeof adapter.prepare>>;
    const preset = (label: string, submit: Prepared["submit"]): Prepared => ({
      label,
      createMask: (canvas) => canvas,
      submit,
    });
    let resolveOld!: (value: Prepared) => void;
    prepare.mockImplementation(async (_token, _kind, binding) => {
      if (binding.revision === 1)
        return new Promise((resolve) => {
          resolveOld = resolve;
        });
      if (binding.revision === 2) throw new Error("当前定义无法加载");
      return preset("最新定义", newSubmit);
    });
    const { WorkflowCanvasView } = await import(
      "@/components/workflow/workflow-canvas"
    );
    const detail = canvas();
    const { rerender } = show(detail);
    const updateSource = (revision?: number | "model") =>
      rerender(
        <WorkflowCanvasView
          canvas={detail}
          accessToken="token"
          projectName="Workflow"
          imageModels={[model]}
          videoModels={[]}
          imageActions={
            revision
              ? { repaint: revision === "model" ? binding : source(revision) }
              : undefined
          }
        />,
      );
    fireEvent.click(button("重绘"));
    const image = screen.getByAltText("重绘原图");
    Object.defineProperties(image, {
      naturalWidth: { value: 200 },
      naturalHeight: { value: 200 },
    });
    fireEvent.load(image);
    const mask = screen.getByLabelText<HTMLCanvasElement>("重绘选区");
    mask.setPointerCapture = vi.fn();
    vi.spyOn(mask, "getContext").mockReturnValue(null);
    vi.spyOn(mask, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 200, 200),
    );
    vi.spyOn(mask, "toBlob").mockImplementation((callback) =>
      callback(new Blob(["mask"], { type: "image/png" })),
    );
    for (const kind of ["pointerdown", "pointerup"])
      fireEvent(
        mask,
        new MouseEvent(kind, { bubbles: true, clientX: 50, clientY: 50 }),
      );
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "保留高光" },
    });
    updateSource(1);
    expect(screen.getByText("正在同步来源…")).toBeVisible();
    expect(button("重绘")).toBeDisabled();
    updateSource(2);
    expect(await screen.findByText("当前定义无法加载")).toBeVisible();
    expect(button("重绘")).toBeDisabled();
    updateSource(3);
    expect(await screen.findByText("最新定义")).toBeVisible();
    await act(async () => resolveOld(preset("旧定义", oldSubmit)));
    expect(screen.queryByText("旧定义")).toBeNull();
    expect(screen.getByLabelText("重绘选区")).toBe(mask);
    expect(screen.getByRole("textbox")).toHaveValue("保留高光");
    expect(button("撤销")).toBeEnabled();
    updateSource();
    expect(
      screen.getByRole("button", { name: "未绑定来源 · 去设置" }),
    ).toBeEnabled();
    expect(button("重绘")).toBeDisabled();
    if (target === "model") {
      updateSource("model");
      expect(screen.getByText("Fixture Edit")).toBeVisible();
      expect(screen.queryByText("最新定义")).toBeNull();
      api.createImageRegionEditJob.mockResolvedValue({
        job: { id: "native", status: "succeeded" },
      });
      api.fetchWorkflowCanvas.mockResolvedValue({ canvas: detail });
    } else {
      updateSource(3);
      expect(await screen.findByText("最新定义")).toBeVisible();
    }
    expect(screen.getByLabelText("重绘选区")).toBe(mask);
    expect(screen.getByRole("textbox")).toHaveValue("保留高光");
    api.uploadFile.mockResolvedValue({ asset: { id: "mask-asset" } });
    api.fetchJob.mockResolvedValue({ job: { id: "job", status: "queued" } });
    fireEvent.click(button("重绘"));
    if (target === "model") {
      await waitFor(() =>
        expect(api.createImageRegionEditJob).toHaveBeenCalledExactlyOnceWith(
          "token",
          expect.objectContaining({
            operation: "repaint",
            note: "保留高光",
            selectionAssetId: "mask-asset",
            binding: expect.objectContaining({ modelId: "edit" }),
          }),
          expect.any(AbortSignal),
        ),
      );
      expect(newSubmit).not.toHaveBeenCalled();
    } else {
      await waitFor(() =>
        expect(newSubmit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            note: "保留高光",
            maskAssetId: "mask-asset",
          }),
        ),
      );
      expect(prepare.mock.calls.at(-1)?.[2]).toEqual(source(3));
      expect(api.createImageRegionEditJob).not.toHaveBeenCalled();
    }
    expect(oldSubmit).not.toHaveBeenCalled();
    expect(api.uploadFile).toHaveBeenCalledTimes(1);
  },
);
