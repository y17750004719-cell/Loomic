import { describe, expect, it } from "vitest";
import { workflowCanvasContentSchema } from "../../packages/shared/src/contracts.js";
import {
  imageUpscaleRequestSchema,
  isUpscaleResolutionSupported,
  upscaleResolutionSupport,
} from "../../packages/shared/src/image-erase.js";

const base = {
  inputModes: ["image-to-image"],
  resolutions: ["2k", "4k", "8k"],
  outputFormats: ["png"],
  qualities: [],
  maxOutputs: 1,
};

describe("upscale resolution capabilities", () => {
  it("uses declared tiers and objective size bounds", () => {
    expect(upscaleResolutionSupport(base)).toEqual({
      supports2k: true,
      supports4k: true,
      supports8k: true,
    });
    expect(upscaleResolutionSupport({ ...base, resolutions: ["1k"] })).toEqual({
      supports2k: false,
      supports4k: false,
      supports8k: false,
    });
    expect(
      upscaleResolutionSupport({
        ...base,
        resolutions: [],
        customSize: {
          minEdge: 128,
          maxEdge: 4096,
          minArea: 1,
          maxArea: 8_294_400,
          minRatio: 0.1,
          maxRatio: 10,
          align: 16,
        },
      }),
    ).toEqual({ supports2k: true, supports4k: true, supports8k: false });
    expect(
      isUpscaleResolutionSupported({ ...base, resolutions: ["2k"] }, "8k"),
    ).toBe(false);
  });

  it("accepts stored 8K actions and upscale requests", () => {
    expect(upscaleResolutionSupport(base).supports8k).toBe(true);
    expect(
      imageUpscaleRequestSchema.safeParse({
        operation: "upscale",
        canvasId: "00000000-0000-4000-8000-000000000001",
        sourceNodeId: "source",
        imageAssetId: "00000000-0000-4000-8000-000000000002",
        binding: { connectionId: "provider/connection", modelId: "model" },
        requestId: "00000000-0000-4000-8000-000000000003",
        resolution: "8k",
      }).success,
    ).toBe(true);
    const content = {
      format: "loomic-workflow",
      version: 1,
      nodes: [
        {
          id: "result",
          type: "image-input",
          position: { x: 0, y: 0 },
          data: {
            imageAction: {
              kind: "upscale",
              sourceNodeId: "source",
              imageAssetId: "00000000-0000-4000-8000-000000000002",
              resolution: "8k",
              params: { prompt: "detail", steps: 24, enabled: true },
            },
          },
        },
      ],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    };
    expect(
      workflowCanvasContentSchema.parse(content).nodes[0]?.data.imageAction,
    ).toMatchObject({
      resolution: "8k",
      params: { prompt: "detail", steps: 24, enabled: true },
    });
    expect(
      workflowCanvasContentSchema.safeParse({
        ...content,
        nodes: [
          {
            ...content.nodes[0],
            data: {
              imageAction: {
                ...content.nodes[0].data.imageAction,
                kind: "expand",
              },
            },
          },
        ],
      }).success,
    ).toBe(false);
  });
});
