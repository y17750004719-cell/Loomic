import type { ImageModelInfo } from "@/lib/server-api";
import { imageActionAdapters } from "@/providers/addons";
import type { WorkflowCanvasContent } from "@loomic/shared";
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
  getFlow,
  hasRunningHub,
  show,
} from "./workflow-canvas.fixtures";

const api = getApi();
const model: ImageModelInfo = {
  id: "relay/images:edit",
  model: "edit",
  providerId: "relay",
  connectionId: "images",
  displayName: "Fixture Expand",
  provider: "relay",
  description: "fixture",
  imageCapabilities: {
    supportsEditMask: true,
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
  connectionId: "relay/images",
  modelId: "edit",
} as const;
const findPanel = () => screen.getByRole("region", { name: "扩图面板" });
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 800;
      naturalHeight = 400;
      onload?: (() => void) | null;
      set src(_src: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
});
afterEach(() => vi.restoreAllMocks());

async function open() {
  fireEvent.click(button("扩图"));
  const panel = within(findPanel());
  expect(await panel.findByText("800 × 400")).toBeVisible();
  return panel;
}

function pointer(element: HTMLElement, event: string, x: number, y: number) {
  element.setPointerCapture ??= vi.fn();
  const input = new MouseEvent(event, {
    clientX: x,
    clientY: y,
    button: 0,
    bubbles: true,
  });
  Object.defineProperty(input, "pointerId", { value: 1 });
  fireEvent(element, input);
}

it("uses each edge at the contained image scale, and keeps an unbound editor open through settings", async () => {
  show(canvas(), [], {
    imageActions: { repaint: binding },
    imageModels: [model],
  });
  const panel = await open();
  expect(panel.getByRole("button", { name: "生成" })).toBeDisabled();
  expect(
    within(panel.getByRole("group", { name: "通用比例" })).getAllByRole(
      "button",
    ),
  ).toHaveLength(7);
  expect(
    within(panel.getByRole("group", { name: "社交媒体" })).getAllByRole(
      "button",
    ),
  ).toHaveLength(5);
  fireEvent.click(panel.getByRole("button", { name: "正方形" }));
  expect(panel.getByText("800 × 800")).toBeVisible();
  for (const [name, x, y, expected, release] of [
    ["向上扩图", 0, -50, "800 × 900", "pointerup"],
    ["向下扩图", 0, 50, "800 × 1000", "pointercancel"],
    ["向左扩图", -50, 0, "900 × 1000", "lostpointercapture"],
    ["向右扩图", 50, 0, "1000 × 1000", "pointerup"],
  ] as const) {
    const edge = button(name);
    pointer(edge, "pointerdown", 200, 200);
    pointer(edge, "pointermove", 200 + x, 200 + y);
    pointer(edge, release, 200 + x, 200 + y);
    expect(panel.getByText(expected)).toBeVisible();
  }
  expect(panel.getByRole("button", { name: "自由" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(panel.getByRole("button", { name: "未绑定来源 · 去设置" }));
  expect(
    within(screen.getByRole("dialog")).getByRole("button", { name: "扩图" }),
  ).toBeVisible();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(panel.getByText("1000 × 1000")).toBeVisible();
  fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });
  expect(findPanel()).toBeVisible();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("region", { name: "扩图面板" })).toBeNull();
});

it("holds the panel during slider drag, switches free to original and disables oversized output", async () => {
  show(canvas(), [], {
    imageActions: { expand: binding },
    imageModels: [model],
  });
  const panel = await open();
  const slider = panel.getByRole("slider");
  expect(slider).toHaveAttribute("min", "1");
  expect(slider).toHaveAttribute("max", "3");
  expect(slider).toHaveAttribute("step", "0.1");
  const originalLeft = findPanel().style.left;
  pointer(slider, "pointerdown", 0, 0);
  fireEvent.change(slider, { target: { value: "2" } });
  expect(panel.getByText("1600 × 800")).toBeVisible();
  expect(panel.getByRole("button", { name: "原始比例" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(findPanel().style.left).toBe(originalLeft);
  pointer(slider, "pointercancel", 0, 0);
  expect(findPanel().style.left).not.toBe(originalLeft);
  const edge = button("向右扩图");
  pointer(edge, "pointerdown", 0, 0);
  pointer(edge, "pointermove", 1600, 0);
  expect(panel.getByRole("alert")).toHaveTextContent("4096px");
  expect(panel.getByRole("button", { name: "生成" })).toBeDisabled();
  fireEvent.click(panel.getByRole("button", { name: "取消" }));
  expect(screen.queryByRole("region", { name: "扩图面板" })).toBeNull();
});

it.each(["model", "workflow", "app"] as const)(
  "creates a pre-sized non-destructive placeholder for %s",
  async (variant) => {
    const adapter = imageActionAdapters.find(
      ({ sourceType }) => sourceType === "runninghub",
    );
    if (variant !== "model" && !hasRunningHub)
      throw new Error("RunningHub fixture is unavailable");
    const submit = vi.fn().mockResolvedValue("expand-job");
    if (variant !== "model" && adapter)
      vi.spyOn(adapter, "prepare").mockResolvedValue({
        label: "Fixture Expand",
        submit,
      });
    api.createImageRegionEditJob.mockResolvedValue({
      job: { id: "expand-job" },
    });
    api.fetchJob.mockResolvedValue({
      job: {
        id: "expand-job",
        status: "queued",
        job_type: variant === "model" ? "image_generation" : "workflow_run",
      },
    });
    const detail = canvas();
    const original = detail.content.nodes[0];
    show(detail, [], {
      imageModels: [model],
      imageActions: {
        expand: variant === "model" ? binding : { type: "runninghub", variant },
      },
    });
    const panel = await open();
    await panel.findByText("Fixture Expand");
    const slider = panel.getByRole("slider");
    fireEvent.change(slider, { target: { value: "1.5" } });
    const note = panel.getByRole("textbox", { name: "扩图描述（选填）" });
    if (variant !== "workflow")
      fireEvent.change(note, { target: { value: "  延伸海边  " } });
    fireEvent.keyDown(note, { key: "Enter", isComposing: true });
    fireEvent.keyDown(note, { key: "Enter", shiftKey: true });
    expect(panel.getByRole("button", { name: "生成" })).toBeEnabled();
    fireEvent.keyDown(note, { key: "Enter" });
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "扩图面板" })).toBeNull(),
    );
    const expand = { top: 100, bottom: 100, left: 200, right: 200 };
    const request = {
      imageAssetId: "asset-two",
      expand,
      note: variant === "workflow" ? "" : "延伸海边",
    };
    const result = getFlow().props.nodes?.find(
      ({ data }) => data.imageAction?.kind === "expand",
    );
    expect(result?.position.x).toBeGreaterThan(original?.position.x ?? 0);
    expect(result?.data).toMatchObject({
      aspectRatio: "1200:600",
      status: "queued",
      imageAction: request,
    });
    expect(getFlow().props.nodes?.[0]?.data).toMatchObject(
      original?.data ?? {},
    );
    if (variant === "model") {
      await waitFor(() =>
        expect(api.createImageRegionEditJob).toHaveBeenCalledWith(
          "token",
          expect.objectContaining({
            ...request,
            nodeId: result?.id,
            binding: {
              connectionId: binding.connectionId,
              modelId: binding.modelId,
            },
            operation: "expand",
            requestId: expect.any(String),
          }),
        ),
      );
    } else {
      await waitFor(() =>
        expect(submit).toHaveBeenCalledWith(
          expect.objectContaining({
            ...request,
            nodeId: result?.id,
            idempotencyKey: expect.any(String),
          }),
        ),
      );
    }
    expect(api.saveWorkflowCanvas.mock.calls[0]?.[2].nodes).toContainEqual(
      expect.objectContaining({ id: result?.id }),
    );
    expect(api.uploadFile).not.toHaveBeenCalled();
  },
);

it("keeps the padding and note when the global expand source changes", async () => {
  const { WorkflowCanvasView } = await import(
    "@/components/workflow/workflow-canvas"
  );
  const detail = canvas();
  const nextModel = {
    ...model,
    id: "relay/images:next",
    model: "next",
    displayName: "Next Expand",
  };
  const nextBinding = { ...binding, modelId: nextModel.model };
  const imageModels = [model, nextModel];
  const view = show(detail, [], {
    imageModels,
    imageActions: { expand: binding },
  });
  const panel = await open();
  const note = panel.getByRole("textbox", { name: "扩图描述（选填）" });
  const edge = button("向右扩图");
  pointer(edge, "pointerdown", 200, 200);
  pointer(edge, "pointermove", 250, 200);
  pointer(edge, "pointerup", 250, 200);
  fireEvent.change(note, { target: { value: "保留扩图草稿" } });
  view.rerender(
    <WorkflowCanvasView
      canvas={detail}
      accessToken="token"
      projectName="Workflow"
      imageModels={imageModels}
      videoModels={[]}
      imageActions={{ expand: nextBinding }}
    />,
  );
  expect(await panel.findByText("Next Expand")).toBeVisible();
  expect(panel.getByText("900 × 400")).toBeVisible();
  expect(note).toHaveValue("保留扩图草稿");
  api.createImageRegionEditJob.mockResolvedValue({ job: { id: "expand-job" } });
  await act(async () =>
    fireEvent.click(panel.getByRole("button", { name: "生成" })),
  );
  expect(api.createImageRegionEditJob).toHaveBeenCalledWith(
    "token",
    expect.objectContaining({
      binding: {
        connectionId: nextBinding.connectionId,
        modelId: nextBinding.modelId,
      },
      expand: { left: 0, right: 100, top: 0, bottom: 0 },
      note: "保留扩图草稿",
    }),
  );
});

it.each([
  [400, "model"],
  [503, "model"],
  [400, "runninghub"],
  [503, "runninghub"],
] as const)(
  "applies the expand retry policy for HTTP %i on %s",
  async (status, sourceType) => {
    const isModel = sourceType === "model";
    const source = isModel
      ? binding
      : { type: "runninghub", variant: "workflow" };
    const key = isModel ? "requestId" : "runKey";
    const submit = vi.fn();
    const adapter = imageActionAdapters.find(
      (item) => item.sourceType === sourceType,
    );
    if (!isModel) {
      if (!adapter) throw new Error("RunningHub fixture is unavailable");
      vi.spyOn(adapter, "prepare").mockResolvedValue({
        label: "Fixture Expand",
        submit,
      });
    }
    const request = isModel ? api.createImageRegionEditJob : submit;
    request.mockRejectedValueOnce(
      Object.assign(new Error("请求失败"), { status }),
    );
    request.mockResolvedValue(
      isModel ? { job: { id: "expand-job" } } : "expand-job",
    );
    show(canvas(), [], {
      imageModels: [model],
      imageActions: { expand: source },
    });
    const panel = await open();
    await panel.findByText("Fixture Expand");
    fireEvent.change(panel.getByRole("slider"), { target: { value: "1.5" } });
    // Do not advance the 1.5s autosave debounce when checking the immediate write.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await act(async () =>
      fireEvent.click(panel.getByRole("button", { name: "生成" })),
    );
    const queued: WorkflowCanvasContent =
      api.saveWorkflowCanvas.mock.calls[0]?.[2];
    const firstRun = queued.nodes.find(
      ({ data }) => data.imageAction?.kind === "expand",
    );
    const firstKey = firstRun?.data.imageAction?.[key];
    expect(firstKey).toEqual(expect.any(String));
    const failed = getFlow().props.nodes?.find(({ id }) => id === firstRun?.id);
    expect(failed?.data.status).toBe("failed");
    if (status === 400) {
      expect(failed?.data.imageAction).not.toHaveProperty(key);
      expect(failed?.data.imageAction).not.toHaveProperty("source");
      expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(2);
      const saved: WorkflowCanvasContent =
        api.saveWorkflowCanvas.mock.calls[1]?.[2];
      const savedFailure = saved.nodes.find(({ id }) => id === firstRun?.id);
      expect(savedFailure?.data.status).toBe("failed");
      expect(savedFailure?.data.imageAction).not.toHaveProperty(key);
      expect(savedFailure?.data.imageAction).not.toHaveProperty("source");
    } else {
      expect(failed?.data.imageAction).toMatchObject({
        [key]: firstKey,
        source,
      });
      expect(api.saveWorkflowCanvas).toHaveBeenCalledTimes(1);
    }
    await act(async () => fireEvent.click(button("重试")));
    expect(request).toHaveBeenCalledTimes(2);
    const results = getFlow().props.nodes?.filter(
      ({ data }) => data.imageAction?.kind === "expand",
    );
    expect(results).toHaveLength(1);
    expect(results?.[0]).toMatchObject({
      id: firstRun?.id,
      data: { jobId: "expand-job" },
    });
    const retryKey = results?.[0]?.data.imageAction?.[key];
    expect(retryKey).toEqual(expect.any(String));
    if (status === 400) expect(retryKey).not.toBe(firstKey);
    else expect(retryKey).toBe(firstKey);
  },
);
