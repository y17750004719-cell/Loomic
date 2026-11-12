import "@testing-library/jest-dom/vitest";
import assert from "node:assert/strict";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { canvas, getApi, show } from "./workflow-canvas.fixtures";
const api = getApi();

describe("workflow image loop", () => {
  it("keeps the original composer outside the scaled preview and saves resized dimensions", async () => {
    const detail = canvas();
    const generator = detail.content.nodes[0];
    assert(generator);
    generator.width = 360;
    generator.height = 280;
    const view = show(detail);
    const preview = view.container.querySelector(
      '[data-generator-kind="image"]',
    );
    assert(preview);
    expect(preview).toHaveStyle({ width: "360px", height: "280px" });
    expect(preview).not.toContainElement(
      screen.getByPlaceholderText("今天我们要创作什么"),
    );
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    const stored = api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].nodes[0];
    expect(stored).toMatchObject({ width: 360, height: 280 });
  });

  it("protects an in-progress upload when leaving without persisting temporary running state", async () => {
    const detail = canvas();
    detail.content.nodes = [
      {
        id: "input",
        type: "image-input",
        position: { x: 0, y: 0 },
        data: { label: "图片素材" },
      },
    ];
    detail.content.edges = [];
    let finishUpload!: (value: unknown) => void;
    api.uploadFile.mockReturnValue(
      new Promise((resolve) => {
        finishUpload = resolve;
      }),
    );
    const beforeLeaveRef = { current: null as (() => Promise<void>) | null };
    const view = show(detail, [], { beforeLeaveRef });
    const fileInput = view.container.querySelector('input[type="file"]');
    assert(fileInput);
    fireEvent.change(fileInput, {
      target: {
        files: [new File(["image"], "input.png", { type: "image/png" })],
      },
    });
    expect(screen.getByRole("button", { name: "正在上传" })).toBeDisabled();
    const beforeLeave = beforeLeaveRef.current;
    assert(beforeLeave);
    await act(async () => {
      await expect(beforeLeave()).rejects.toThrow("图片正在上传");
    });
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(api.saveWorkflowCanvas).toHaveBeenCalled());
    expect(
      api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].nodes[0].data.status,
    ).toBeUndefined();
    await act(async () => {
      finishUpload({ asset: { id: "uploaded" } });
    });
    await waitFor(() => expect(screen.getByRole("img")).toBeInTheDocument());
    await act(async () => {
      await beforeLeave();
    });
    expect(
      api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].nodes[0].data.assetId,
    ).toBe("uploaded");
  });

  it("submits a video with a saved first frame and restores playable output without persisting blob URLs", async () => {
    const OriginalURL = URL;
    class VideoURL extends OriginalURL {
      static createObjectURL = vi.fn(() => "blob:workflow-video");
      static revokeObjectURL = vi.fn();
    }
    vi.stubGlobal("URL", VideoURL);
    const detail = canvas();
    detail.content.nodes = [
      {
        id: "video",
        type: "video-generator",
        position: { x: 0, y: 0 },
        data: {
          label: "视频",
          prompt: "animate the penguin",
          model: "video-model",
          duration: 4,
          resolution: "720p",
          aspectRatio: "16:9",
          firstFrameAssetId: "frame-asset",
          outputs: [],
        },
      },
    ];
    detail.content.edges = [];
    api.createVideoGenerationJob.mockResolvedValue({
      job: { id: "video-job", status: "queued" },
    });
    api.fetchJob.mockResolvedValue({
      job: {
        id: "video-job",
        job_type: "video_generation",
        status: "succeeded",
        result: {
          asset_id: "video-asset",
          width: 1280,
          height: 720,
          mime_type: "video/mp4",
          duration_seconds: 4,
        },
      },
    });
    const view = show(detail, [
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
          defaultDuration: 4,
          maxResolution: "720p",
          maxInputImages: 2,
        },
      },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "生成视频" }));
    await waitFor(() =>
      expect(api.createVideoGenerationJob).toHaveBeenCalledWith(
        "token",
        expect.objectContaining({
          node_id: "video",
          model: "video-model",
          duration: 4,
          input_images: [expect.stringContaining("data:image/png")],
        }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("生成视频预览")).toHaveAttribute(
        "src",
        "blob:workflow-video",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    const stored = api.saveWorkflowCanvas.mock.calls.at(-1)?.[2];
    expect(stored.nodes[0].data.outputs[0]).toMatchObject({
      assetId: "video-asset",
      durationSeconds: 4,
    });
    expect(stored.nodes[0].data.firstFrameAssetId).toBe("frame-asset");
    expect(JSON.stringify(stored)).not.toMatch(/blob:|data:image/);
    view.unmount();
    expect(VideoURL.revokeObjectURL).toHaveBeenCalledWith(
      "blob:workflow-video",
    );
  });

  it("switches historical outputs downstream and persists IDs without embedded image bytes", async () => {
    show();
    const preview = within(screen.getByRole("region", { name: "preview" }));
    await waitFor(() =>
      expect(preview.getByRole("img")).toHaveAttribute(
        "src",
        expect.stringContaining("data:image/png"),
      ),
    );
    const previousImage = preview.getByRole("img").getAttribute("src");
    fireEvent.click(
      screen.getByRole("button", { name: "选择第 1 个生成结果" }),
    );
    await waitFor(() =>
      expect(preview.getByRole("img").getAttribute("src")).not.toBe(
        previousImage,
      ),
    );
    expect(screen.getByText("未保存")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    const content = api.saveWorkflowCanvas.mock.calls.at(-1)?.[2];
    expect(content.nodes[0].data.currentOutputId).toBe("one");
    expect(content.edges).toHaveLength(1);
    expect(JSON.stringify(content)).not.toContain("data:image");
    expect(content.nodes[0].data.outputs).toHaveLength(2);
  });

  it("recovers a completed task while retaining history and the selected result", async () => {
    const detail = canvas();
    const generator = detail.content.nodes[0];
    assert(generator);
    generator.data.jobId = "pending";
    generator.data.status = "running";
    api.fetchJob.mockResolvedValue({
      job: {
        id: "pending",
        status: "succeeded",
        result: {
          asset_id: "new-asset",
          width: 64,
          height: 64,
          mime_type: "image/png",
        },
      },
    });
    show(detail);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "选择第 3 个生成结果" }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    const data = api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].nodes[0].data;
    expect(data.jobId).toBeUndefined();
    expect(
      data.outputs.map((item: { assetId: string }) => item.assetId),
    ).toEqual(["asset-one", "asset-two", "new-asset"]);
  });

  it("keeps the task ID after a post-submission save failure and warns before losing edits", async () => {
    api.createImageGenerationJob.mockResolvedValue({
      job: { id: "new-job", status: "queued" },
    });
    api.fetchJob.mockResolvedValue({
      job: {
        id: "new-job",
        status: "queued",
        attempt_count: 0,
        max_attempts: 3,
      },
    });
    api.saveWorkflowCanvas
      .mockResolvedValueOnce({ version: 2 })
      .mockRejectedValue(new Error("Disk unavailable"));
    show();
    fireEvent.click(screen.getByRole("button", { name: "生成图片" }));
    await waitFor(() =>
      expect(screen.getByText("保存失败")).toBeInTheDocument(),
    );
    expect(screen.getAllByText("排队中").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "生成图片" })).toBeDisabled();
    const event = new Event("beforeunload", { cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    api.saveWorkflowCanvas.mockResolvedValue({ version: 3 });
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    expect(
      api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].nodes[0].data.jobId,
    ).toBe("new-job");
    expect(api.createImageGenerationJob).toHaveBeenCalledTimes(1);
  });

  it("allows a manual retry when the image worker ends its first attempt as failed", async () => {
    const detail = canvas();
    const generator = detail.content.nodes[0];
    assert(generator);
    generator.data.jobId = "failed-job";
    generator.data.status = "running";
    api.fetchJob.mockResolvedValue({
      job: {
        id: "failed-job",
        job_type: "image_generation",
        status: "failed",
        attempt_count: 1,
        max_attempts: 3,
        error_message: "Provider unavailable",
      },
    });
    show(detail);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "生成图片" })).toBeEnabled(),
    );
    expect(screen.getByText("Provider unavailable")).toBeInTheDocument();
  });
});
