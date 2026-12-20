// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GenerationModelsSection } from "@/components/generation-models-section";
import { notifyModelDirectoryChanged } from "@/lib/model-directory-sync";

const { fetchImageModels, fetchVideoModels } = vi.hoisted(() => ({
  fetchImageModels: vi.fn(),
  fetchVideoModels: vi.fn(),
}));

vi.mock("@/lib/server-api", () => ({ fetchImageModels, fetchVideoModels }));

afterEach(cleanup);

describe("GenerationModelsSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reloads the opened catalog after a provider settings change", async () => {
    fetchImageModels.mockResolvedValue({ models: [] });
    render(<GenerationModelsSection />);
    await screen.findByText("暂无可用图像模型。");
    fetchImageModels.mockResolvedValue({
      models: [
        {
          id: "provider/added",
          displayName: "Newly available image",
          description: "",
          provider: "Fixture",
        },
      ],
    });
    act(notifyModelDirectoryChanged);
    expect(
      await screen.findByRole("heading", { name: "Newly available image" }),
    ).toBeInTheDocument();
    expect(fetchImageModels).toHaveBeenCalledTimes(2);
    expect(fetchVideoModels).not.toHaveBeenCalled();
  });

  it("shows declared image options and marks only actual required inputs", async () => {
    fetchImageModels.mockResolvedValue({
      models: [
        {
          id: "provider/image-one",
          displayName: "Image One",
          description: "Image model description",
          provider: "Provider",
          protocol: "openai-image",
          imageCapabilities: {
            outputFormats: ["png", "webp"],
            qualities: ["low", "high"],
            resolutions: ["1k", "2k"],
            defaultResolution: "2k",
            inputModes: ["text-to-image", "image-to-image"],
            maxInputImages: 4,
            maxOutputs: 1,
            requestFields: ["quality", "aspect_ratio"],
          },
        },
      ],
    });

    render(<GenerationModelsSection />);

    expect(
      await screen.findByRole("heading", { name: "Image One" }),
    ).toBeInTheDocument();
    expect(screen.getByText("文生图, 图生图")).toBeInTheDocument();
    expect(screen.getByText("图生图时必填")).toBeInTheDocument();
    expect(screen.getByText("最多 4 张")).toBeInTheDocument();
    expect(screen.getByText("默认：2k")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "图像生成模型" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "当前图像模型：Image One",
    );
    expect(screen.getByText("quality, aspect_ratio")).not.toBeVisible();

    fireEvent.click(screen.getByText("API 字段与已接入路由"));
    expect(screen.getByText("quality, aspect_ratio")).toBeInTheDocument();
    expect(screen.getAllByText("必填")).toHaveLength(2);
  });

  it("loads video models on demand and distinguishes unsupported from undeclared", async () => {
    fetchImageModels.mockResolvedValue({ models: [] });
    fetchVideoModels.mockResolvedValue({
      models: [
        {
          id: "provider/video-one",
          displayName: "Video One",
          description: "Video model description",
          provider: "Provider",
          capabilities: {
            textToVideo: true,
            imageToVideo: true,
            videoToVideo: false,
            audio: false,
          },
          limits: {
            maxDuration: 10,
            allowedDurations: [5, 10],
            maxResolution: "1080p",
            maxInputImages: 1,
          },
        },
      ],
    });

    render(<GenerationModelsSection />);
    await screen.findByText("暂无可用图像模型。");
    expect(fetchVideoModels).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "视频生成" }));

    expect(
      await screen.findByRole("heading", { name: "Video One" }),
    ).toBeInTheDocument();
    expect(screen.getByText("此模式需要参考图")).toBeInTheDocument();
    expect(screen.queryByText("此模式需要源视频")).not.toBeInTheDocument();
    expect(screen.getAllByText("不支持")).toHaveLength(2);
    expect(screen.getAllByText("未声明").length).toBeGreaterThan(1);
  });

  it("shows fetch errors with retry and keeps incomplete model metadata visible", async () => {
    fetchImageModels
      .mockRejectedValueOnce(new Error("Image service unavailable"))
      .mockResolvedValueOnce({
        models: [
          {
            id: "provider/image-basic",
            displayName: "Image Basic",
            description: "",
            provider: "Provider",
          },
        ],
      });

    render(<GenerationModelsSection />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Image service unavailable",
    );
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(
      await screen.findByRole("heading", { name: "Image Basic" }),
    ).toBeInTheDocument();
    expect(screen.getByText("该模型未声明详细能力。")).toBeInTheDocument();
    await waitFor(() => expect(fetchImageModels).toHaveBeenCalledTimes(2));
  });

  it.each([true, false])(
    "uses capabilities to show SVG/GIF details (declared=%s)",
    async (details) => {
      fetchImageModels.mockResolvedValue({
        models: [
          {
            id: "image-special",
            displayName: "Special Image",
            provider: "Provider",

            ...(details
              ? {
                  imageCapabilities: {
                    outputFormats: ["png", "svg", "gif"],
                    qualities: [],
                    resolutions: [],
                    inputModes: ["text-to-image", "image-to-image"],
                    maxOutputs: 1,
                    svg: {
                      modes: ["text-to-image"],
                      model: "author-model",
                      modelRequired: true,
                      reasoningEfforts: ["low", "high"],
                    },
                    gif: {
                      modes: ["text-to-image"],
                      frameCountRange: [2, 16],
                      minFrameDurationMs: 20,
                      frameDurationStepMs: 10,
                    },
                  },
                }
              : {}),
          },
        ],
      });

      render(<GenerationModelsSection />);
      await screen.findByRole("heading", { name: "Special Image" });

      if (details) {
        expect(
          screen.getByText("SVG", { selector: "dt" }).parentElement,
        ).toHaveTextContent("支持");
        expect(
          screen.getByText("GIF 动画", { selector: "dt" }).parentElement,
        ).toHaveTextContent("支持");
        expect(screen.getByText("SVG 模式").parentElement).toHaveTextContent(
          "文生图",
        );
        expect(
          screen.getByText("SVG 模式").parentElement,
        ).not.toHaveTextContent("图生图");
        expect(
          screen.getByText("SVG 绘图模型").parentElement,
        ).toHaveTextContent("author-model必填");
        expect(
          screen.getByText("SVG 推理强度").parentElement,
        ).toHaveTextContent("low, high");
        expect(
          screen.getByText("GIF 动画模式").parentElement,
        ).toHaveTextContent("文生图");
        expect(
          screen.getByText(/2–16 frames, from 20 ms in 10 ms steps/),
        ).toBeInTheDocument();
      } else {
        expect(
          screen.queryByText("SVG", { selector: "dt" }),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByText("GIF 动画", { selector: "dt" }),
        ).not.toBeInTheDocument();
        expect(screen.getByText("该模型未声明详细能力。")).toBeInTheDocument();
      }
    },
  );

  it.each([
    {
      capabilities: undefined,
      limits: { maxDuration: 12, maxResolution: "1080p", maxInputImages: 0 },
    },
    {
      capabilities: {
        textToVideo: true,
        imageToVideo: false,
        videoToVideo: true,
        audio: false,
      },
      limits: undefined,
    },
    {
      capabilities: {
        textToVideo: true,
        imageToVideo: false,
        videoToVideo: true,
        audio: false,
      },
      limits: {},
    },
  ])(
    "keeps partial video metadata readable (%j)",
    async ({ capabilities, limits }) => {
      fetchImageModels.mockResolvedValue({ models: [] });
      fetchVideoModels.mockResolvedValue({
        models: [
          {
            id: "partial-video",
            displayName: "Partial Video",
            provider: "Provider",
            capabilities,
            limits,
          },
        ],
      });
      render(<GenerationModelsSection />);
      await screen.findByText("暂无可用图像模型。");
      fireEvent.click(screen.getByRole("button", { name: "视频生成" }));
      await screen.findByRole("heading", { name: "Partial Video" });

      expect(
        screen.getByRole("region", { name: "模型目录" }),
      ).not.toHaveTextContent("undefined");
      if (!capabilities) {
        expect(
          screen.getByText("文生视频", { selector: "dt" }).parentElement,
        ).toHaveTextContent("未声明");
        expect(screen.queryByText("此模式需要源视频")).not.toBeInTheDocument();
        expect(
          screen.getByText("时长", { selector: "dt" }).parentElement,
        ).toHaveTextContent("最多 12 秒");
      } else {
        expect(screen.getByText("此模式需要源视频")).toBeInTheDocument();
        expect(screen.queryByText("此模式需要参考图")).not.toBeInTheDocument();
        expect(
          screen.getByText("时长", { selector: "dt" }).parentElement,
        ).toHaveTextContent("未声明");
        expect(screen.getByText("最多参考图").parentElement).toHaveTextContent(
          "未声明",
        );
      }
    },
  );

  it("isolates video errors and retries while preserving image selection and cached data", async () => {
    fetchImageModels.mockResolvedValue({
      models: [
        { id: "image-first", displayName: "First Image", provider: "Provider" },
        {
          id: "image-second",
          displayName: "Second Image",
          provider: "Provider",
        },
      ],
    });
    let finishRetry!: (result: { models: unknown[] }) => void;
    fetchVideoModels
      .mockRejectedValueOnce(new Error("Video service unavailable"))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRetry = resolve;
          }),
      );
    render(<GenerationModelsSection />);
    await screen.findByRole("heading", { name: "First Image" });

    fireEvent.change(screen.getByRole("combobox", { name: "图像生成模型" }), {
      target: { value: "name:second image" },
    });
    expect(
      screen.getByRole("heading", { name: "Second Image" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "当前图像模型：Second Image",
    );
    fireEvent.click(screen.getByRole("button", { name: "视频生成" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Video service unavailable",
    );
    expect(
      screen.queryByRole("list", { name: "image models" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "图像生成" }));
    expect(
      screen.getByRole("heading", { name: "Second Image" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "视频生成" }));
    expect(fetchVideoModels).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(screen.getByText("正在加载视频模型…")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(async () =>
      finishRetry({
        models: [
          {
            id: "video-ready",
            displayName: "Ready Video",
            provider: "Provider",
          },
        ],
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "Ready Video" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "视频生成模型" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "图像生成" }));
    fireEvent.click(screen.getByRole("button", { name: "视频生成" }));
    expect(fetchImageModels).toHaveBeenCalledTimes(1);
    expect(fetchVideoModels).toHaveBeenCalledTimes(2);
  });
});

it("lists each family once, shows distinct specs, and searches exact channels and variants", async () => {
  const common = {
    outputFormats: ["png", "svg"],
    qualities: [],
    resolutions: ["2k", "4k", "8k"],
    thinkingLevels: ["minimal", "high"],
    layerDecomposition: "prompt-multi-image",
    svg: { modes: ["text-to-image"] },
    requestFields: ["thinkingLevel"],
  };
  const model = (
    displayName: string,
    providerId: string,
    capabilities: Record<string, unknown> = common,
  ) => ({
    id: `${providerId}:${displayName}`,
    displayName,
    model: displayName,
    providerId,
    provider: providerId,
    description: "",
    imageCapabilities: capabilities,
  });
  fetchImageModels.mockResolvedValue({
    models: [
      model("nano-banana-3", "change2pro"),
      ...["2k", "4k", "8k"].map((resolution) =>
        model(`gemini-nano-banana-3-${resolution}`, "comfyui"),
      ),
      model("zhenzhen-image-nb-3", "ZHENZHEN", {
        ...common,
        outputFormats: ["png"],
        thinkingLevels: [],
        layerDecomposition: undefined,
        svg: undefined,
        requestFields: ["image_size"],
      }),
      model("gpt-image-2.5-sunburst", "change2pro"),
      model("gpt-image-2.5-flare", "comfyui"),
    ],
  });
  render(<GenerationModelsSection />);
  await screen.findByRole("heading", { name: "Nano Banana 3" });
  expect(screen.getByText("2 个模型家族")).toBeVisible();
  expect(
    screen.getAllByRole("button", { name: /^Nano Banana 3/ }),
  ).toHaveLength(1);
  expect(screen.getByRole("button", { name: "通用能力" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByText("拆图层", { selector: "dt" })).toBeVisible();
  expect(
    screen.getByText("思考等级", { selector: "dt" }).parentElement,
  ).toHaveTextContent("minimal, high");
  const search = screen.getByRole("searchbox", { name: "搜索模型" });
  fireEvent.change(search, { target: { value: "ZHENZHEN" } });
  expect(screen.getByRole("button", { name: "ZHENZHEN" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.queryByText("拆图层", { selector: "dt" })).toBeNull();
  expect(
    screen.getByText("思考等级", { selector: "dt" }).parentElement,
  ).not.toHaveTextContent("minimal, high");
  fireEvent.click(screen.getByText("API 字段与已接入路由"));
  expect(screen.getByText("ZHENZHEN · zhenzhen-image-nb-3")).toBeVisible();
  expect(screen.getByText("image_size")).toBeVisible();
  fireEvent.change(search, { target: { value: "nano-banana-3-8k" } });
  expect(screen.getByText("1 个模型家族")).toBeVisible();
  expect(screen.getByRole("button", { name: "通用能力" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByText("comfyui · gemini-nano-banana-3-8k")).toBeVisible();
  fireEvent.change(search, { target: { value: "does-not-match" } });
  expect(screen.getByText("未找到匹配的模型")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "清空搜索" }));
  fireEvent.click(screen.getByRole("button", { name: /^GPT Image 2.5/ }));
  expect(screen.getByRole("heading", { name: "GPT Image 2.5" })).toBeVisible();
  expect(screen.queryByRole("group", { name: "能力规格" })).toBeNull();
  expect(screen.getByText("change2pro")).toBeVisible();
  expect(screen.getByText("comfyui")).toBeVisible();
});
