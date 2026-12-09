import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  constructor: vi.fn(),
  generate: vi.fn(),
  query: vi.fn(),
}));
vi.mock("@google/genai", () => ({
  GenerateVideosOperation: class {},
  GoogleGenAI: vi.fn().mockImplementation((options: unknown) => {
    mocks.constructor(options);
    return {
      models: { generateVideos: mocks.generate },
      operations: { getVideosOperation: mocks.query },
    };
  }),
}));

import { GoogleVideoProvider } from "./google-video.js";

describe("GoogleVideoProvider configured connections", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps the official catalog and default constructor compatible", () => {
    const provider = new GoogleVideoProvider("official-key");
    expect(provider.name).toBe("google");
    expect(provider.models).toHaveLength(6);
    expect(mocks.constructor).toHaveBeenCalledWith({ apiKey: "official-key" });
  });

  it("uses the configured key, URL and scoped model ID with existing Veo limits", async () => {
    const model = "custom/video:veo-2.0-generate-001";
    const provider = new GoogleVideoProvider("custom-key", {
      name: "custom/video",
      baseUrl: "https://gemini.example.test",
      modelMap: { [model]: "veo-2.0-generate-001" },
    });
    mocks.generate.mockResolvedValue({
      done: true,
      response: {
        generatedVideos: [
          { video: { uri: "https://cdn.example.test/clip.mp4" } },
        ],
      },
    });
    const generated = await provider.generate({
      model,
      prompt: "A cat",
      duration: 5,
    });
    expect(provider.name).toBe("custom/video");
    expect(provider.models).toMatchObject([
      { id: model, limits: { maxDuration: 8 } },
    ]);
    expect(mocks.constructor).toHaveBeenCalledWith({
      apiKey: "custom-key",
      httpOptions: {
        baseUrl: "https://gemini.example.test",
        apiVersion: "v1beta",
      },
    });
    expect(mocks.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "veo-2.0-generate-001",
        prompt: "A cat",
      }),
    );
    expect(generated).toMatchObject({
      durationSeconds: 5,
      width: 1280,
      height: 720,
    });
  });

  it("queries a persisted operation from a fresh provider without embedding its key in the output", async () => {
    const id = "models/veo-2.0-generate-001/operations/task-1";
    mocks.generate.mockResolvedValueOnce({ name: id });
    mocks.query.mockResolvedValueOnce({
      done: true,
      response: {
        generatedVideos: [
          {
            video: {
              uri: "https://generativelanguage.googleapis.com/v1beta/files/clip:download",
            },
          },
        ],
      },
    });
    const submitted = await new GoogleVideoProvider(
      "private-key",
    ).createPrediction({
      model: "google-official/veo-2.0-generate-001",
      prompt: "fixture",
    });
    const result = await new GoogleVideoProvider("private-key").getPrediction(
      submitted.id,
    );
    expect(result).toMatchObject({
      status: "succeeded",
      id,
      output: expect.stringContaining("files/clip"),
    });
    expect(result.output).not.toContain("private-key");
    expect(mocks.query).toHaveBeenCalledWith({
      operation: expect.objectContaining({ name: id }),
    });
    expect(mocks.generate).toHaveBeenCalledOnce();
  });

  it("does not advertise unknown video capabilities or another protocol's models", () => {
    const provider = new GoogleVideoProvider("key", {
      modelMap: { sora: "sora-2" },
    });
    expect(provider.models).toEqual([]);
  });
});
