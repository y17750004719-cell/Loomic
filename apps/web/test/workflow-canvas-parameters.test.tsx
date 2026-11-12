import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { canvas, getApi, show } from "./workflow-canvas.fixtures";

const api = getApi();

describe("workflow generation parameters", () => {
  it("saves image model, prompt, quality, format and custom dimensions from the shared controls", async () => {
    const user = userEvent.setup();
    show(canvas(), [], {
      imageModels: [
        {
          id: "image-a",
          displayName: "Image A",
          description: "",
          provider: "test",
        },
        {
          id: "image-b",
          displayName: "Image B",
          description: "",
          provider: "test",
          supportsOutputFormat: true,
        },
      ],
    });
    await user.click(screen.getByRole("button", { name: "选择图像模型" }));
    await user.click(await screen.findByRole("menuitem", { name: "Image B" }));
    fireEvent.change(screen.getByRole("textbox", { name: "提示词" }), {
      target: { value: "a blue penguin" },
    });
    await user.click(screen.getByRole("button", { name: "图像设置" }));
    const settings = within(screen.getByRole("dialog", { name: "图像设置" }));
    await user.click(settings.getByRole("button", { name: "中" }));
    await user.click(settings.getByRole("button", { name: "WebP" }));
    await user.click(settings.getByRole("button", { name: "16:9(2k)" }));
    await user.click(settings.getByText("自定义比例"));
    fireEvent.change(settings.getByRole("textbox", { name: "自定义宽高比" }), {
      target: { value: "21:9" },
    });
    fireEvent.change(settings.getByRole("combobox", { name: "分辨率" }), {
      target: { value: "1k" },
    });
    await user.click(settings.getByRole("button", { name: "关闭图像设置" }));
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    expect(
      api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].nodes[0].data,
    ).toMatchObject({
      model: "image-b",
      prompt: "a blue penguin",
      quality: "medium",
      outputFormat: "webp",
      aspectRatio: "21:9",
      resolution: "1k",
    });
    expect(
      api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].nodes[0],
    ).toMatchObject({
      width: 400,
      height: 400,
    });
  });

  it("normalizes a changed video model and submits the selected video parameters", async () => {
    const detail = canvas();
    detail.content.nodes = [
      {
        id: "video",
        type: "video-generator",
        position: { x: 0, y: 0 },
        data: { label: "Video", prompt: "animate", outputs: [] },
      },
    ];
    detail.content.edges = [];
    const limits = {
      maxDuration: 8,
      allowedDurations: [4, 8],
      defaultDuration: 4,
      allowedAspectRatios: ["16:9", "9:16"],
      maxResolution: "1080p" as const,
      maxInputImages: 2,
    };
    show(detail, [
      {
        id: "video-a",
        displayName: "Video A",
        description: "",
        provider: "test",
        limits,
      },
      {
        id: "video-b",
        displayName: "Video B",
        description: "",
        provider: "test",
        limits,
      },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "选择视频模型" }));
    fireEvent.click(screen.getByRole("button", { name: "Video B" }));
    fireEvent.click(screen.getByRole("button", { name: "视频参数" }));
    fireEvent.click(screen.getByRole("button", { name: "9:16" }));
    fireEvent.click(screen.getByRole("button", { name: "8s" }));
    fireEvent.click(screen.getByRole("button", { name: "1080p" }));
    fireEvent.click(screen.getByRole("button", { name: "视频参数" }));
    expect(document.querySelector('[data-generator-kind="video"]')).toHaveStyle(
      {
        width: "225px",
        height: "400px",
      },
    );
    api.createVideoGenerationJob.mockResolvedValue({
      job: { id: "video-job", status: "queued" },
    });
    api.fetchJob.mockResolvedValue({
      job: { id: "video-job", status: "queued" },
    });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "提示词" }), {
      key: "Enter",
    });
    await waitFor(() =>
      expect(api.createVideoGenerationJob).toHaveBeenCalledWith(
        "token",
        expect.objectContaining({
          model: "video-b",
          aspect_ratio: "9:16",
          duration: 8,
          resolution: "1080p",
        }),
      ),
    );
    expect(
      api.saveWorkflowCanvas.mock.calls[0]?.[2].nodes[0].data,
    ).toMatchObject({
      model: "video-b",
      aspectRatio: "9:16",
      duration: 8,
      resolution: "1080p",
    });
  });
});
