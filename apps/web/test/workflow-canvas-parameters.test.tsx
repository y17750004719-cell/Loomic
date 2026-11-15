import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { canvas, getApi, show } from "./workflow-canvas.fixtures";

const api = getApi();

describe("workflow generation parameters", () => {
  it("syncs image capability controls when switching protocols", async () => {
    const user = userEvent.setup();
    const detail = canvas();
    const generator = detail.content.nodes[0];
    if (!generator) throw new Error("Expected an image generator node");
    generator.data.model = "gemini-nano";
    show(detail, [], {
      imageModels: [
        {
          id: "gemini-nano",
          model: "nano-banana-2.1",
          displayName: "Gemini Nano",
          description: "",
          provider: "relay/image-gemini",
          optionsProvider: "gemini",
          imageCapabilities: {
            outputFormats: ["png"],
            qualities: [],
            resolutions: ["1k", "2k", "4k"],
            defaultResolution: "1k",
            requestFields: ["aspectRatio", "imageSize", "thinkingLevel"],
            inputModes: ["text-to-image", "image-to-image"],
            maxInputImages: 14,
            maxOutputs: 1,
            thinkingLevels: ["minimal", "medium", "high"],
            defaultThinkingLevel: "medium",
          },
        },
        {
          id: "openai-nano",
          model: "nano-banana-2.1",
          displayName: "OpenAI Nano",
          description: "",
          provider: "relay/image-openai",
          optionsProvider: "openai",
          imageCapabilities: {
            outputFormats: [],
            qualities: ["auto", "low", "medium", "high"],
            resolutions: ["auto"],
            requestFields: ["aspect_ratio", "quality"],
            inputModes: ["text-to-image", "image-to-image"],
            maxOutputs: 1,
          },
        },
      ],
    });

    await user.click(screen.getByRole("button", { name: "图像设置" }));
    let settings = within(screen.getByRole("dialog", { name: "图像设置" }));
    expect(settings.queryByText("质量")).not.toBeInTheDocument();
    expect(settings.getByText("思考等级")).toBeInTheDocument();
    expect(settings.getByRole("button", { name: "中等" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(settings.getByRole("button", { name: "清晰度 1K" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(settings.getByRole("button", { name: "高" }));
    expect(settings.getByRole("button", { name: "高" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(settings.getByRole("button", { name: "关闭图像设置" }));

    await user.click(screen.getByRole("button", { name: "选择图像模型" }));
    await user.click(await screen.findByText("OpenAI Nano"));
    await user.click(screen.getByRole("button", { name: "图像设置" }));
    settings = within(screen.getByRole("dialog", { name: "图像设置" }));
    expect(settings.queryByText("思考等级")).not.toBeInTheDocument();
    expect(settings.getByRole("button", { name: "高" })).toBeInTheDocument();
    expect(
      settings.getByRole("button", { name: "清晰度 自动" }),
    ).toHaveAttribute("aria-pressed", "true");
    const clarity = settings.getByText("清晰度");
    const quality = settings.getByText("质量");
    expect(
      clarity.compareDocumentPosition(quality) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("switches from a maximum-quality provider to Gemini Nano without throwing", async () => {
    const user = userEvent.setup();
    const detail = canvas();
    const generator = detail.content.nodes[0];
    if (!generator) throw new Error("Expected an image generator node");
    generator.data.model = "ZHENZHEN/z-image:zhenzhen-image-nb-2";
    generator.data.quality = "max";
    show(detail, [], {
      imageModels: [
        {
          id: "ZHENZHEN/z-image:zhenzhen-image-nb-2",
          model: "zhenzhen-image-nb-2",
          displayName: "ZHENZHEN Nano",
          description: "",
          provider: "ZHENZHEN/z-image",
          optionsProvider: "zhenzhen",
          supportsOutputFormat: true,
          imageCapabilities: {
            outputFormats: ["png"],
            qualities: ["auto", "low", "medium", "high", "xhigh", "max"],
            resolutions: ["1k", "2k", "4k"],
            defaultResolution: "1k",
            requestFields: ["aspect_ratio", "quality"],
            inputModes: ["text-to-image", "image-to-image"],
            maxOutputs: 1,
          },
        },
        {
          id: "gemini-nano",
          model: "nano-banana-2.1",
          displayName: "Gemini Nano",
          description: "",
          provider: "relay/image-gemini",
          optionsProvider: "gemini",
          imageCapabilities: {
            outputFormats: ["png"],
            qualities: [],
            resolutions: ["1k", "2k", "4k"],
            defaultResolution: "1k",
            requestFields: ["aspectRatio", "imageSize", "thinkingLevel"],
            inputModes: ["text-to-image", "image-to-image"],
            maxInputImages: 14,
            maxOutputs: 1,
            thinkingLevels: ["minimal", "medium", "high"],
            defaultThinkingLevel: "medium",
          },
        },
      ],
    });

    await user.click(screen.getByRole("button", { name: "选择图像模型" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Gemini Nano" }),
    );

    expect(
      screen.getByRole("button", { name: "选择图像模型" }),
    ).toHaveTextContent("Gemini Nano");
    await user.click(screen.getByRole("button", { name: "图像设置" }));
    const settings = within(screen.getByRole("dialog", { name: "图像设置" }));
    expect(settings.queryByText("质量")).not.toBeInTheDocument();
    expect(settings.getByText("思考等级")).toBeInTheDocument();
    expect(settings.getByRole("button", { name: "清晰度 1K" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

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
    expect(
      settings.getByText("自定义比例").closest("details"),
    ).not.toHaveAttribute("open");
    expect(settings.getByRole("button", { name: "清晰度 4K" })).toBeVisible();
    await user.click(settings.getByRole("button", { name: "中" }));
    await user.click(settings.getByRole("button", { name: "WebP" }));
    await user.click(settings.getByRole("button", { name: "清晰度 2K" }));
    await user.click(settings.getByRole("button", { name: "16:9" }));
    expect(settings.getByRole("button", { name: "清晰度 2K" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(settings.getByText("自定义比例"));
    fireEvent.change(settings.getByRole("textbox", { name: "自定义宽高比" }), {
      target: { value: "21:9" },
    });
    await user.click(settings.getByRole("button", { name: "清晰度 1K" }));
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
