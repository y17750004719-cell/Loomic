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
  const stage = canvas.parentElement!.parentElement!;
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

it("ends an explicit native failure on first attempt and only resubmits on a new click", async () => {
  const api = await import("@/lib/server-api");
  const create = vi.spyOn(api, "createImageEraseJob");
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
  create.mockResolvedValueOnce({ job: failed } as never).mockResolvedValueOnce({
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
            erase: {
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
              imageCapabilities: { regionEdit: "openai-mask" },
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
      />
    </WorkflowCanvasContext.Provider>,
  );
  const image = screen.getByAltText("擦除原图");
  Object.defineProperties(image, {
    naturalWidth: { value: 200 },
    naturalHeight: { value: 200 },
  });
  fireEvent.load(image);
  const canvas = screen.getByLabelText<HTMLCanvasElement>("擦除选区");
  canvas.setPointerCapture = vi.fn();
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 200, 200),
  );
  fireEvent(
    canvas,
    new MouseEvent("pointerdown", { bubbles: true, clientX: 50, clientY: 50 }),
  );
  fireEvent(
    canvas,
    new MouseEvent("pointerup", { bubbles: true, clientX: 80, clientY: 80 }),
  );
  expect(canvasApi).toHaveBeenCalled();
  const submit = screen.getByRole("button", { name: "移除" });
  fireEvent.click(submit);
  fireEvent.click(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent("可能再次计费");
  expect(create).toHaveBeenCalledTimes(1);
  expect(fetchJob).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "撤销" })).toBeEnabled();
  fireEvent.click(submit);
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[0]?.[1].requestId).not.toBe(
    create.mock.calls[1]?.[1].requestId,
  );
  expect(uploadAsset).toHaveBeenCalledTimes(2);
  expect(syncRemote).toHaveBeenCalledTimes(1);
});
