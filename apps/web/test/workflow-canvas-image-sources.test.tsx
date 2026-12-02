import type { ImageModelInfo } from "@/lib/server-api";
import { imageActionAdapters } from "@/providers/addons";
import type { WorkflowActions } from "@loomic/shared";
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
    supportsEditMask: true,
    transparentBackground: true,
    outputFormats: ["png"],
    qualities: [],
    resolutions: [],
    inputModes: ["image-to-image"],
    maxInputImages: 2,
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

async function selectBinding(detail = canvas(), initial: WorkflowActions = {}) {
  const { WorkflowCanvasView } = await import(
    "@/components/workflow/workflow-canvas"
  );
  let imageActions = initial;
  api.fetchWorkspaceSettings.mockImplementation(async () => ({
    settings: { imageActions },
  }));
  const apply = async (
    _token: string,
    patch: { imageActions: WorkflowActions },
  ) => {
    imageActions = Object.fromEntries(
      Object.entries(patch.imageActions).filter(([, source]) => source),
    );
    return { settings: { imageActions } };
  };
  api.updateWorkspaceSettings.mockImplementation(apply);
  const refresh = vi.fn(async () => {
    const { settings } = await api.fetchWorkspaceSettings("token");
    mount.rerender(
      <WorkflowCanvasView
        canvas={detail}
        accessToken="token"
        projectName="Workflow"
        imageModels={[model]}
        imageActions={settings.imageActions}
        refreshImageActions={refresh}
      />,
    );
  });
  const mount = show(detail, [], {
    imageModels: [model],
    imageActions,
    refreshImageActions: refresh,
  });
  fireEvent.click(button("图片工具设置"));
  fireEvent.click(button("工具来源"));
  const dialog = within(screen.getByRole("dialog"));
  const pick = (action: string) => {
    fireEvent.click(dialog.getByRole("button", { name: action }));
    fireEvent.change(dialog.getByRole("combobox", { name: /^来源/ }), {
      target: { value: "model" },
    });
    const field = dialog.getByRole("combobox", { name: /^模型/ });
    fireEvent.change(field, { target: { value: model.id } });
    return field;
  };
  const save = async () => {
    const submit = dialog.getByRole("button", { name: "保存绑定" });
    expect(submit).toBeEnabled();
    await act(async () => fireEvent.click(submit));
  };
  return { dialog, pick, save, apply, refresh };
}

it("reads global sources, ignores legacy canvas bindings and saves and clears expand globally", async () => {
  const detail = canvas();
  detail.content.actions = { expand: { ...binding, modelId: "legacy" } };
  const { dialog, pick, save, apply, refresh } = await selectBinding(detail, {
    repaint: binding,
  });
  fireEvent.click(dialog.getByRole("button", { name: "扩图" }));
  expect(dialog.getByRole("combobox", { name: /^来源/ })).toHaveValue("");
  expect(
    dialog.getByText("配置图片工具来源（全局作用于所有画布）"),
  ).toBeVisible();
  pick("扩图");
  let ack!: () => void;
  api.updateWorkspaceSettings.mockImplementationOnce(
    (token, patch) =>
      new Promise((resolve) => {
        ack = () => resolve(apply(token, patch));
      }),
  );
  await save();
  expect(api.updateWorkspaceSettings).toHaveBeenCalledWith("token", {
    imageActions: { expand: binding, repaint: binding },
  });
  expect(dialog.queryByText("已保存绑定")).toBeNull();
  await act(async () => ack());
  expect(await dialog.findByText("已保存绑定")).toBeVisible();
  expect(refresh).toHaveBeenCalledTimes(1);
  await act(async () =>
    fireEvent.click(dialog.getByRole("button", { name: "清除配置" })),
  );
  expect(await dialog.findByText("已清除绑定")).toBeVisible();
  expect(api.updateWorkspaceSettings).toHaveBeenLastCalledWith("token", {
    imageActions: { expand: undefined, repaint: binding },
  });
  expect(api.saveWorkflowCanvas).not.toHaveBeenCalled();
});

it("merges concurrent saves against the latest workspace settings", async () => {
  const { pick, save, apply } = await selectBinding();
  let ack!: () => void;
  api.updateWorkspaceSettings.mockImplementationOnce(
    (token, patch) =>
      new Promise((resolve) => {
        ack = () => resolve(apply(token, patch));
      }),
  );
  pick("抠图");
  await save();
  pick("扩图");
  await save();
  expect(api.updateWorkspaceSettings).toHaveBeenCalledTimes(1);
  await act(async () => ack());
  await waitFor(() =>
    expect(api.updateWorkspaceSettings).toHaveBeenCalledTimes(2),
  );
  expect(api.updateWorkspaceSettings).toHaveBeenLastCalledWith("token", {
    imageActions: { cutout: binding, expand: binding },
  });
});

it("preserves the form after a failed global save and allows retry", async () => {
  const { dialog, pick, save } = await selectBinding();
  const field = pick("扩图");
  api.updateWorkspaceSettings.mockRejectedValueOnce(new Error("测试保存失败"));
  await save();
  expect(await dialog.findByText("测试保存失败")).toBeVisible();
  expect(field).toHaveValue(model.id);
  await save();
  expect(await dialog.findByText("已保存绑定")).toBeVisible();
  expect(api.updateWorkspaceSettings).toHaveBeenCalledTimes(2);
});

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
