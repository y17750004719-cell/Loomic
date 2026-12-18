import assert from "node:assert/strict";
import type { WorkflowNode } from "@/components/workflow/types";
import { constrainGenerationDimensions } from "@/components/workflow/utils/generation-dimensions";
import { expect, it } from "vitest";

function generator(
  data: WorkflowNode["data"],
  type: WorkflowNode["type"] = "image-generator",
): WorkflowNode {
  return { id: "node", type, position: { x: 0, y: 0 }, data };
}

it.each([
  ["1:1", 1],
  ["21:9", 21 / 9],
  ["9:16", 9 / 16],
  ["1.5", 1.5],
])(
  "uses the selected %s ratio before a result exists",
  (aspectRatio, ratio) => {
    const node = constrainGenerationDimensions(
      generator({ label: "Image", aspectRatio }),
    );
    assert(node.width && node.height);
    expect(node.width / node.height).toBeCloseTo(ratio, 10);
    expect(Math.max(node.width, node.height)).toBe(400);
  },
);

it("uses the selected result dimensions ahead of the generation settings", () => {
  const node = generator({
    label: "Image",
    aspectRatio: "1:1",
    currentOutputId: "landscape",
    outputs: [
      {
        id: "landscape",
        assetId: "asset",
        jobId: "job",
        width: 1600,
        height: 900,
        mimeType: "image/png",
        createdAt: "2026-11-12",
      },
    ],
  });
  const resized = constrainGenerationDimensions({
    ...node,
    width: 800,
    height: 200,
  });
  expect(resized).toMatchObject({ width: 800, height: 450 });
  expect(constrainGenerationDimensions(resized)).toBe(resized);
  expect(
    constrainGenerationDimensions({
      ...resized,
      data: { ...resized.data, aspectRatio: "9:16" },
    }),
  ).toMatchObject({ width: 800, height: 450 });
});

it("uses video result dimensions and keeps both dimensions above the resize minimum", () => {
  const node = generator(
    {
      label: "Video",
      currentOutputId: "video",
      outputs: [
        {
          id: "video",
          assetId: "asset",
          jobId: "job",
          width: 1080,
          height: 1920,
          mimeType: "video/mp4",
          createdAt: "2026-11-12",
        },
      ],
    },
    "video-generator",
  );
  const resized = constrainGenerationDimensions({
    ...node,
    width: 40,
    height: 40,
  });
  expect(resized.width).toBe(80);
  assert(resized.width && resized.height);
  expect(resized.width / resized.height).toBeCloseTo(9 / 16, 10);
});

it("constrains image inputs, keeps preview nodes unchanged, and falls back for incomplete ratios", () => {
  expect(
    constrainGenerationDimensions(
      generator({ label: "Input", aspectRatio: "9:16" }, "image-input"),
    ),
  ).toMatchObject({ width: 225, height: 400 });
  const preview = generator({ label: "Preview" }, "image-preview");
  expect(constrainGenerationDimensions(preview)).toBe(preview);
  expect(
    constrainGenerationDimensions(
      generator({ label: "Image", aspectRatio: "16:" }),
    ),
  ).toMatchObject({ width: 400, height: 400 });
  expect(
    constrainGenerationDimensions(
      generator({ label: "Video" }, "video-generator"),
    ),
  ).toMatchObject({ width: 400, height: 225 });
});
