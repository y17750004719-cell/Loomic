import { describe, expect, it } from "vitest";
import {
  connectedWorkflowImages,
  isValidWorkflowConnection,
} from "../../packages/shared/src/contracts.js";
import { imageToolModelBindingFor } from "../../packages/shared/src/image-erase.js";
import { isLayerDecompositionOnlyModel } from "../../packages/shared/src/image-generation.js";
import {
  type LayerFrameItem,
  computeLayerCompositionSignature,
  isLayerFrameCompositeFresh,
  layerDecompositionOptionsSchema,
  layerDecompositionRequestSchema,
  validateLayerDecompositionRequestForCapabilities,
} from "../../packages/shared/src/layer-frame.js";
import { resolveImageCapabilitiesForProtocol } from "../../packages/shared/src/models/image-catalog/index.js";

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
  const note = "拆".repeat(10_000);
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

it.each(["doubao-seedream-5-5", "seedream-v5.5/layer-decomposition"])(
  "keeps the 2000-character limit and rejects options for %s",
  (model) => {
    const imageCapabilities = resolveImageCapabilitiesForProtocol(
      model,
      "openai",
    );
    const validate = validateLayerDecompositionRequestForCapabilities;
    expect(
      validate({ note: "拆".repeat(2000) }, imageCapabilities),
    ).toBeUndefined();
    expect(validate({ note: "拆".repeat(2001) }, imageCapabilities)).toContain(
      "2000",
    );
    expect(validate({ note: "", options: {} }, imageCapabilities)).toContain(
      "不支持",
    );
  },
);

it("validates advanced options against the bound model's limits", () => {
  const caps = {
    layerDecompositionOptions: {
      maxPromptLength: 10_000,
      numLayersRange: [3, 6] as const,
      supportsNamedLayers: true,
      maxLayerDescriptionLength: 300,
      resolutions: ["1k", "2k", "4k"],
      aspectRatios: ["auto", "21:9"],
      supportsSeed: false,
    },
  };
  const options = layerDecompositionOptionsSchema.parse({
    numLayers: 3,
    layers: [" 背景 ", "人物", "道具"],
    resolution: "4k",
    aspectRatio: "21:9",
  });
  expect(options.layers?.[0]).toBe("背景");
  const validate = validateLayerDecompositionRequestForCapabilities;
  expect(
    validate({ note: "拆".repeat(10_000), options }, caps),
  ).toBeUndefined();
  expect(
    validate({ note: "", options: { ...options, seed: 0 } }, caps),
  ).toContain("种子");
  expect(validate({ note: "", options: { resolution: "8k" } }, caps)).toContain(
    "清晰度",
  );
  expect(
    validate({ note: "", options: { aspectRatio: "5:2" } }, caps),
  ).toContain("比例");
  expect(
    validate({ note: "", options: { layers: ["甲", "乙"] } }, caps),
  ).toContain("3 到 6");
  expect(
    validate(
      { note: "", options: { layers: ["拆".repeat(301), "乙", "丙"] } },
      caps,
    ),
  ).toContain("300");
  expect(
    layerDecompositionOptionsSchema.safeParse({ ...options, numLayers: 4 })
      .success,
  ).toBe(false);
  expect(
    layerDecompositionOptionsSchema.safeParse({
      layers: ["拆".repeat(501), "乙", "丙"],
    }).success,
  ).toBe(false);
});

describe("layer decomposition models", () => {
  it.each(["doubao-seedream-5-5", "dola-seedream-5-5-260101"])(
    "enables the official parameter on %s",
    (model) => {
      expect(
        resolveImageCapabilitiesForProtocol(model, "openai").layerDecomposition,
      ).toBe("parameter");
    },
  );

  it.each(["seedream-v5.5", "seedream-v5-pro"])(
    "does not enable decomposition on %s",
    (model) => {
      expect(
        resolveImageCapabilitiesForProtocol(model, "openai").layerDecomposition,
      ).toBeUndefined();
    },
  );

  it.each([
    "seedream-v5.5/layer-decomposition",
    "ark/seedream-v5-flash/layer-decomposition",
    "p/c:seedream-v5-pro-260101/layer-decomposition",
  ])("isolates %s", (model) => {
    const imageCapabilities = resolveImageCapabilitiesForProtocol(
      model,
      "openai",
    );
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
      imageToolModelBindingFor({ ...entry, protocol: "gemini" }, "decompose"),
    ).toEqual({ connectionId: "p/c", modelId: model });
    expect(
      imageToolModelBindingFor(
        { ...entry, imageCapabilities: { inputModes: ["image-to-image"] } },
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
