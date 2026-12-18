import { expect, it } from "vitest";
import { emptyWorkflowContent } from "../../../../apps/server/src/features/canvas/workflow-canvas-service.js";
import { workflowThumbnailAssetId } from "../../../../apps/server/src/features/canvas/workflow-thumbnail.js";

it("uses the first image node and its selected output, with an empty fallback", () => {
  expect(workflowThumbnailAssetId(emptyWorkflowContent)).toBeUndefined();
  expect(workflowThumbnailAssetId({ invalid: true })).toBeUndefined();
  expect(
    workflowThumbnailAssetId({
      ...emptyWorkflowContent,
      nodes: [
        {
          id: "orphan",
          type: "missing-addon-node",
          position: { x: 0, y: 0 },
          data: { label: "Unavailable", pluginField: true },
        },
      ],
    }),
  ).toBeUndefined();
  const input = {
    id: "input",
    type: "image-input",
    position: { x: 0, y: 0 },
    data: { label: "input", assetId: "uploaded" },
  };
  const output = (id: string) => ({
    id,
    assetId: id,
    mimeType: "image/png",
    width: 10,
    height: 10,
    jobId: id,
    createdAt: "2026-11-12T00:00:00Z",
  });
  const generator = {
    id: "gen",
    type: "image-generator",
    position: { x: 0, y: 0 },
    data: {
      label: "result",
      outputs: [output("first"), output("selected")],
      currentOutputId: "selected",
    },
  };
  expect(
    workflowThumbnailAssetId({
      ...emptyWorkflowContent,
      nodes: [input, generator],
    }),
  ).toBe("uploaded");
  expect(
    workflowThumbnailAssetId({
      ...emptyWorkflowContent,
      nodes: [generator, input],
    }),
  ).toBe("selected");
});
