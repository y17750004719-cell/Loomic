import "@testing-library/jest-dom/vitest";
import { ImageEraseEditor } from "@/components/workflow/nodes/image-erase-editor";
import type { WorkflowCanvasContextValue } from "@/components/workflow/types";
import { WorkflowCanvasContext } from "@/components/workflow/workflow-context";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("preserves tool sizes and hides the brush ring outside the visible image", () => {
  render(
    <WorkflowCanvasContext.Provider
      value={{ imageModels: [] } as unknown as WorkflowCanvasContextValue}
    >
      <ImageEraseEditor
        assetId="fixture"
        nodeId="image"
        left={0}
        top={0}
        width={200}
        height={200}
        onSettings={vi.fn()}
        onClose={vi.fn()}
      />
    </WorkflowCanvasContext.Provider>,
  );
  const original = screen.getByAltText("擦除原图");
  Object.defineProperties(original, {
    naturalWidth: { value: 400 },
    naturalHeight: { value: 400 },
  });
  fireEvent.load(original);
  const canvas = screen.getByLabelText<HTMLCanvasElement>("擦除选区");
  const stage = canvas.parentElement?.parentElement;
  if (!stage) throw new Error("Missing selection stage");
  vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 200, 200),
  );
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
    new DOMRect(-25, -25, 250, 250),
  );
  const ring = () => stage.querySelector("[aria-hidden=true]");
  const hover = (x: number) =>
    fireEvent(
      canvas,
      new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: 60 }),
    );
  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));

  fireEvent.change(screen.getByRole("slider", { name: "画笔粗细" }), {
    target: { value: 40 },
  });
  click("放大");
  expect(screen.getByLabelText("当前缩放")).toHaveTextContent("125%");
  hover(180);
  expect(ring()).toHaveStyle({ left: "180px", top: "60px", width: "40px" });
  hover(210);
  expect(ring()).toBeNull();
  hover(180);
  expect(ring()).not.toBeNull();
  vi.spyOn(canvas, "getContext").mockReturnValue(null);
  fireEvent.pointerCancel(canvas);
  expect(ring()).toBeNull();
  click("橡皮");
  expect(screen.getByRole("slider", { name: "橡皮粗细" })).toHaveValue("24");
  hover(180);
  expect(ring()).toHaveStyle({ width: "24px" });
  click("矩形");
  expect(ring()).toBeNull();
  expect(canvas).toHaveClass("cursor-crosshair");
  expect(screen.getByRole("slider", { name: "矩形粗细" })).toBeDisabled();
  click("画笔");
  expect(screen.getByRole("slider", { name: "画笔粗细" })).toHaveValue("40");
});

it.each(["erase", "repaint"] as const)(
  "preserves the %s selection and description until a manual retry",
  async (operation) => {
    const label = operation === "erase" ? "擦除" : "重绘";
    const api = await import("@/lib/server-api");
    const create = vi.spyOn(api, "createImageRegionEditJob");
    const fetchJob = vi.spyOn(api, "fetchJob");
    const failed = {
      id: "first",
      job_type: "image_generation",
      status: "failed",
      attempt_count: 1,
      max_attempts: 3,
      error_message: "模拟失败",
      generation_completed_at: "completed",
    } as const;
    create
      .mockRejectedValueOnce(new Error("提交回执丢失"))
      .mockResolvedValueOnce({ job: failed } as never)
      .mockResolvedValueOnce({
        job: {
          ...failed,
          id: "second",
          status: "succeeded",
          result: { asset_id: "result" },
        },
      } as never);
    const uploadAsset = vi.fn(async () => "selection");
    const syncRemote = vi.fn(async () => {});
    const onClose = vi.fn();
    const canvasApi = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
      (callback) => callback(new Blob(["image"], { type: "image/png" })),
    );
    render(
      <WorkflowCanvasContext.Provider
        value={
          {
            accessToken: "token",
            canvas: { id: "canvas" },
            uploadAsset,
            syncRemote,
            persistNow: vi.fn(async () => {}),
            actions: {
              [operation]: {
                type: "model",
                connectionId: "fixture/test",
                modelId: "edit",
              },
            },
            imageModels: [
              {
                id: "fixture/test:edit",
                providerId: "fixture",
                connectionId: "test",
                model: "edit",
                imageCapabilities: {
                  supportsEditMask: true,
                  inputModes: ["image-to-image"],
                  maxInputImages: 2,
                },
              },
            ],
          } as unknown as WorkflowCanvasContextValue
        }
      >
        <ImageEraseEditor
          assetId="fixture"
          nodeId="image"
          left={0}
          top={0}
          width={200}
          height={200}
          onSettings={vi.fn()}
          onClose={onClose}
          operation={operation}
        />
      </WorkflowCanvasContext.Provider>,
    );
    const image = screen.getByAltText(`${label}原图`);
    Object.defineProperties(image, {
      naturalWidth: { value: 200 },
      naturalHeight: { value: 200 },
    });
    fireEvent.load(image);
    const canvas = screen.getByLabelText<HTMLCanvasElement>(`${label}选区`);
    canvas.setPointerCapture = vi.fn();
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 200, 200),
    );
    fireEvent(
      canvas,
      new MouseEvent("pointerdown", {
        bubbles: true,
        clientX: 50,
        clientY: 50,
      }),
    );
    fireEvent(
      canvas,
      new MouseEvent("pointerup", { bubbles: true, clientX: 80, clientY: 80 }),
    );
    expect(canvasApi).toHaveBeenCalled();
    const note = screen.getByRole("textbox", {
      name: operation === "erase" ? "补充说明" : "描述你想改变什么（选填）",
    });
    fireEvent.change(note, { target: { value: "  保持原来的光照  " } });
    const submit = screen.getByRole("button", {
      name: operation === "erase" ? "移除" : label,
    });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent("提交回执丢失");
    expect(create).toHaveBeenCalledTimes(1);
    expect(note).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: `查询${label}任务` }));
    expect(await screen.findByRole("alert")).toHaveTextContent("可能再次计费");
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]?.[1]).toEqual(create.mock.calls[0]?.[1]);
    expect(uploadAsset).toHaveBeenCalledTimes(1);
    expect(fetchJob).not.toHaveBeenCalled();
    expect(note).toHaveValue("  保持原来的光照  ");
    expect(create.mock.calls[0]?.[1]).toMatchObject({
      operation,
      note: "保持原来的光照",
    });
    expect(screen.getByRole("button", { name: "撤销" })).toBeEnabled();
    fireEvent.click(submit);
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledTimes(3);
    expect(create.mock.calls[0]?.[1].requestId).not.toBe(
      create.mock.calls[2]?.[1].requestId,
    );
    expect(uploadAsset).toHaveBeenCalledTimes(2);
    expect(syncRemote).toHaveBeenCalledTimes(1);
  },
);

it("preserves pixels and description through source switches, and blocks an erased or subthreshold selection", async () => {
  const failedSubmit = vi.fn();
  const submit = vi.fn().mockResolvedValue(undefined);
  const onSettings = vi.fn();
  const uploadAsset = vi.fn();
  const view = (
    sourceKey: string,
    source?: { label: string; submit: typeof submit },
    loading = false,
    sourceError?: string,
  ) => (
    <WorkflowCanvasContext.Provider
      value={
        {
          imageModels: [],
          uploadAsset,
        } as unknown as WorkflowCanvasContextValue
      }
    >
      <ImageEraseEditor
        assetId="fixture"
        nodeId="image"
        left={0}
        top={0}
        width={200}
        height={200}
        operation="repaint"
        onSettings={onSettings}
        onClose={vi.fn()}
        sourceKey={sourceKey}
        sourceLoading={loading}
        source={source}
        sourceError={sourceError}
      />
    </WorkflowCanvasContext.Provider>
  );
  const { rerender } = render(view("unbound"));
  const image = screen.getByAltText("重绘原图");
  Object.defineProperties(image, {
    naturalWidth: { value: 200 },
    naturalHeight: { value: 200 },
  });
  fireEvent.load(image);
  const canvas = screen.getByLabelText<HTMLCanvasElement>("重绘选区");
  let paintedAlpha = 0;
  let brushAlpha = 64;
  const context = {
    globalCompositeOperation: "source-over",
    clearRect: () => {
      paintedAlpha = 0;
    },
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: () => {
      paintedAlpha =
        context.globalCompositeOperation === "destination-out" ? 0 : brushAlpha;
    },
    getImageData: () => ({
      data: new Uint8ClampedArray([255, 0, 255, paintedAlpha]),
    }),
  };
  canvas.setPointerCapture = vi.fn();
  vi.spyOn(canvas, "getContext").mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 200, 200),
  );
  const draw = (x: number) => {
    for (const kind of ["pointerdown", "pointerup"])
      fireEvent(
        canvas,
        new MouseEvent(kind, { bubbles: true, clientX: x, clientY: 50 }),
      );
  };
  const button = (name: string) => screen.getByRole("button", { name });
  fireEvent.click(button("矩形"));
  draw(50);
  expect(button("撤销")).toBeDisabled();
  fireEvent.click(button("画笔"));
  draw(50);
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "保持光线" },
  });
  fireEvent.click(button("未绑定来源 · 去设置"));
  expect(onSettings).toHaveBeenCalledTimes(1);
  rerender(view("A", undefined, true));
  expect(screen.getByText("正在同步来源…")).toBeVisible();
  expect(button("重绘")).toBeDisabled();
  rerender(view("A", { label: "来源 A", submit: failedSubmit }));
  expect(screen.getByText("来源 A")).toBeVisible();
  expect(button("重绘")).toBeDisabled();
  brushAlpha = 255;
  draw(50);
  expect(button("重绘")).toBeEnabled();
  fireEvent.click(button("橡皮"));
  draw(50);
  expect(button("重绘")).toBeDisabled();
  expect(failedSubmit).not.toHaveBeenCalled();
  fireEvent.click(button("撤销"));
  rerender(view("B", undefined, false, "来源不可用"));
  expect(screen.getByRole("alert")).toHaveTextContent("来源不可用");
  expect(button("重绘")).toBeDisabled();
  expect(screen.queryByText("来源 A")).toBeNull();
  rerender(view("B", { label: "来源 B", submit }));
  expect(screen.getByLabelText("重绘选区")).toBe(canvas);
  expect(screen.getByRole("textbox")).toHaveValue("保持光线");
  expect(button("撤销")).toBeEnabled();
  expect(paintedAlpha).toBe(255);
  fireEvent.click(button("重绘"));
  await vi.waitFor(() =>
    expect(submit).toHaveBeenCalledExactlyOnceWith(canvas, "保持光线"),
  );
  expect(failedSubmit).not.toHaveBeenCalled();
  expect(uploadAsset).not.toHaveBeenCalled();
});

it("submits a newly selected mask-free cutout source", async () => {
  const submit = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  render(
    <WorkflowCanvasContext.Provider
      value={{ imageModels: [] } as unknown as WorkflowCanvasContextValue}
    >
      <ImageEraseEditor
        assetId="fixture"
        nodeId="image"
        left={0}
        top={0}
        width={200}
        height={200}
        operation="cutout"
        source={{ label: "新版抠图", submit }}
        onSettings={vi.fn()}
        onClose={onClose}
      />
    </WorkflowCanvasContext.Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "开始抠图" }));
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(submit).toHaveBeenCalledExactlyOnceWith(null, "");
});
