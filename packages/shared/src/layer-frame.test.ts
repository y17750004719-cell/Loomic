import { describe, expect, it } from "vitest";
import {
  connectedWorkflowImages,
  isValidWorkflowConnection,
} from "./contracts.js";
import { imageToolModelBindingFor } from "./image-erase.js";
import { isLayerDecompositionOnlyModel } from "./image-generation.js";
import {
  type LayerFrameItem,
  computeLayerCompositionSignature,
  isLayerFrameCompositeFresh,
  layerDecompositionRequestSchema,
} from "./layer-frame.js";
import { getOpenAIImageCapabilities } from "./providers/openai-image.js";

it("accepts an omitted note and trims before validating the decomposition note limit", () => {
  const uuid = "4927d2e5-639e-421a-8cee-76d90305e373";
  const request = {
    canvasId: uuid,
    imageAssetId: uuid,
    requestId: uuid,
    sourceNodeId: "source",
    nodeId: "frame",
    binding: { connectionId: "relay/layers", modelId: "layers" },
  };
  const note = "拆".repeat(2000);
  expect(layerDecompositionRequestSchema.parse(request).note).toBe("");
  expect(
    layerDecompositionRequestSchema.parse({ ...request, note: ` ${note} ` })
      .note,
  ).toBe(note);
  expect(
    layerDecompositionRequestSchema.safeParse({ ...request, note: `${note}层` })
      .success,
  ).toBe(false);
});

describe("layer decomposition models", () => {
  it.each(["doubao-seedream-5-5", "dola-seedream-5-5-260101"])(
    "enables the official parameter on %s",
    (model) => {
      expect(
        getOpenAIImageCapabilities(model).imageCapabilities.layerDecomposition,
      ).toBe("parameter");
    },
  );

  it.each(["seedream-v5.5", "seedream-v5-pro"])(
    "does not enable decomposition on %s",
    (model) => {
      expect(
        getOpenAIImageCapabilities(model).imageCapabilities.layerDecomposition,
      ).toBeUndefined();
    },
  );

  it.each([
    "seedream-v5.5/layer-decomposition",
    "ark/seedream-v5-flash/layer-decomposition",
    "p/c:seedream-v5-pro-260101/layer-decomposition",
  ])("isolates %s", (model) => {
    const { imageCapabilities } = getOpenAIImageCapabilities(model);
    expect(isLayerDecompositionOnlyModel(imageCapabilities)).toBe(true);
    const entry = {
      id: `p/c:${model}`,
      providerId: "p",
      connectionId: "c",
      protocol: "openai-image",
      model,
      imageCapabilities,
    };
    expect(imageToolModelBindingFor(entry, "decompose")).toEqual({
      connectionId: "p/c",
      modelId: model,
    });
    for (const action of ["cutout", "erase", "repaint", "expand"] as const)
      expect(imageToolModelBindingFor(entry, action)).toBeUndefined();
    expect(
      imageToolModelBindingFor(
        { ...entry, protocol: "responses" },
        "decompose",
      ),
    ).toBeUndefined();
  });
});

it("invalidates a composite when the rendered layers change", () => {
  const layer: LayerFrameItem = {
    id: "layer",
    name: "背景层",
    assetId: "d21d890d-a901-45ed-93a6-8bb3d3d12816",
    x: 0,
    y: 0,
    width: 80,
    height: 80,
    naturalWidth: 80,
    naturalHeight: 80,
    zIndex: 0,
    visible: true,
    locked: false,
  };
  const frame = {
    canvasWidth: 100,
    canvasHeight: 100,
    layers: [layer],
    assetId: "composite",
  };
  const data = {
    ...frame,
    compositeSignature: computeLayerCompositionSignature(frame),
  };
  expect(
    isLayerFrameCompositeFresh({
      ...data,
      layers: [{ ...layer, name: "新名称", locked: true }],
    }),
  ).toBe(true);
  expect(
    isLayerFrameCompositeFresh({ ...data, layers: [{ ...layer, x: 1 }] }),
  ).toBe(false);
  expect(
    computeLayerCompositionSignature({
      ...data,
      layers: [{ ...layer, visible: false }],
    }),
  ).toBe("empty");
});

it("connects a fresh frame only as an image source", () => {
  const assetId = "d21d890d-a901-45ed-93a6-8bb3d3d12816";
  const frame = {
    canvasWidth: 3,
    canvasHeight: 3,
    layers: [
      {
        id: "layer",
        name: "Layer",
        assetId,
        x: 0,
        y: 0,
        width: 3,
        height: 3,
        naturalWidth: 3,
        naturalHeight: 3,
        zIndex: 0,
        visible: true,
        locked: false,
      },
    ],
  };
  const data = {
    ...frame,
    compositeSignature: computeLayerCompositionSignature(frame),
    assetId,
  };
  for (const type of [
    "image-preview",
    "image-generator",
    "video-generator",
    "addon",
  ]) {
    const source = { id: "frame", type: "layer-frame", data };
    const nodes = [source, { id: "target", type, data: {} }];
    const connection = {
      source: "frame",
      target: "target",
      sourceHandle: "image",
      targetHandle: "image",
    };
    expect(isValidWorkflowConnection(nodes, [], connection)).toBe(true);
    expect(connectedWorkflowImages(nodes, [connection], "target")).toEqual({
      image: assetId,
    });
    expect(
      isValidWorkflowConnection(nodes, [], {
        ...connection,
        source: "target",
        target: "frame",
      }),
    ).toBe(false);
    expect(
      connectedWorkflowImages(
        [{ ...source, data: { ...data, compositeSignature: "stale" } }],
        [connection],
        "target",
        true,
      ),
    ).toEqual({});
  }
});
