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
    await screen.findByText("No image models are currently available.");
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
    expect(
      screen.getByText("Text-to-image, Image editing"),
    ).toBeInTheDocument();
    expect(screen.getByText("Required for image editing")).toBeInTheDocument();
    expect(screen.getByText("Up to 4")).toBeInTheDocument();
    expect(screen.getByText("Default: 2k")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Image generation model" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Showing image model: Image One",
    );
    expect(screen.getByText("quality, aspect_ratio")).not.toBeVisible();

    fireEvent.click(screen.getByText("API fields"));
    expect(screen.getByText("quality, aspect_ratio")).toBeInTheDocument();
    expect(screen.getAllByText("Required")).toHaveLength(2);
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
    await screen.findByText("No image models are currently available.");
    expect(fetchVideoModels).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Video generation" }));

    expect(
      await screen.findByRole("heading", { name: "Video One" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Reference image required in this mode"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Source video required in this mode"),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText("Not supported")).toHaveLength(2);
    expect(screen.getAllByText("Undeclared").length).toBeGreaterThan(1);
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
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole("heading", { name: "Image Basic" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "No detailed capabilities have been declared for this model.",
      ),
    ).toBeInTheDocument();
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
        ).toHaveTextContent("Supported");
        expect(
          screen.getByText("Animated GIF", { selector: "dt" }).parentElement,
        ).toHaveTextContent("Supported");
        expect(screen.getByText("SVG modes").parentElement).toHaveTextContent(
          "Text-to-image",
        );
        expect(
          screen.getByText("SVG modes").parentElement,
        ).not.toHaveTextContent("Image editing");
        expect(
          screen.getByText("SVG author model").parentElement,
        ).toHaveTextContent("author-modelRequired");
        expect(
          screen.getByText("SVG reasoning effort").parentElement,
        ).toHaveTextContent("low, high");
        expect(
          screen.getByText("Animated GIF modes").parentElement,
        ).toHaveTextContent("Text-to-image");
        expect(
          screen.getByText(/2–16 frames, from 20 ms in 10 ms steps/),
        ).toBeInTheDocument();
      } else {
        expect(
          screen.queryByText("SVG", { selector: "dt" }),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByText("Animated GIF", { selector: "dt" }),
        ).not.toBeInTheDocument();
        expect(
          screen.getByText(
            "No detailed capabilities have been declared for this model.",
          ),
        ).toBeInTheDocument();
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
      await screen.findByText("No image models are currently available.");
      fireEvent.click(screen.getByRole("button", { name: "Video generation" }));
      await screen.findByRole("heading", { name: "Partial Video" });

      expect(
        screen.getByRole("region", { name: "Generation models" }),
      ).not.toHaveTextContent("undefined");
      if (!capabilities) {
        expect(
          screen.getByText("Text-to-video", { selector: "dt" }).parentElement,
        ).toHaveTextContent("Undeclared");
        expect(
          screen.queryByText("Source video required in this mode"),
        ).not.toBeInTheDocument();
        expect(
          screen.getByText("Duration", { selector: "dt" }).parentElement,
        ).toHaveTextContent("Up to 12 seconds");
      } else {
        expect(
          screen.getByText("Source video required in this mode"),
        ).toBeInTheDocument();
        expect(
          screen.queryByText("Reference image required in this mode"),
        ).not.toBeInTheDocument();
        expect(
          screen.getByText("Duration", { selector: "dt" }).parentElement,
        ).toHaveTextContent("Undeclared");
        expect(
          screen.getByText("Maximum reference images").parentElement,
        ).toHaveTextContent("Undeclared");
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

    fireEvent.change(
      screen.getByRole("combobox", { name: "Image generation model" }),
      { target: { value: "image-second" } },
    );
    expect(
      screen.getByRole("heading", { name: "Second Image" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Showing image model: Second Image",
    );
    fireEvent.click(screen.getByRole("button", { name: "Video generation" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Video service unavailable",
    );
    expect(
      screen.queryByRole("list", { name: "image models" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Image generation" }));
    expect(
      screen.getByRole("heading", { name: "Second Image" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Video generation" }));
    expect(fetchVideoModels).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByText("Loading video models...")).toBeInTheDocument();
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
      screen.getByRole("combobox", { name: "Video generation model" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Image generation" }));
    fireEvent.click(screen.getByRole("button", { name: "Video generation" }));
    expect(fetchImageModels).toHaveBeenCalledTimes(1);
    expect(fetchVideoModels).toHaveBeenCalledTimes(2);
  });
});
