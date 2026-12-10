import { expect, it, vi } from "vitest";
import { getImageAddon } from "../../addons/registry.js";
import type { LocalClient } from "../../database/user.js";
import { createImageEditTool, runImageEdit } from "./image-edit.js";

vi.mock("./asset-service.js", () => ({
  fetchSourceAsset: vi.fn(async () => ({
    url: "https://example.test/source.png",
    title: "Source",
    width: 1600,
    height: 900,
    version: 1,
  })),
}));

it("rejects obsolete canvas placement controls", () => {
  const tool = createImageEditTool({
    createUserClient: () => ({}) as LocalClient,
    availableModels: [],
  });
  expect(() =>
    tool.schema.parse({
      sourceAssetId: "asset-1",
      instruction: "Make it red",
      placementX: 100,
    }),
  ).toThrow();
});

it("parses the real ZHENZHEN 2.6 edit contract with a title and rejects text-only formats", () => {
  const model = "zhenzhen-image-g-v2.6-sunburst";
  const id = `ZHENZHEN/z-image:${model}`;
  const provider = getImageAddon(id)?.createImageProvider({
    providerId: "ZHENZHEN",
    connectionId: "z-image",
    apiKey: "fixture",
    protocol: "openai-image",
    baseUrl: "https://provider.test",
    enabled: true,
    capabilities: ["image"],
    models: [model],
  });
  if (!provider) throw new Error("ZHENZHEN image provider is required");
  const tool = createImageEditTool({
    createUserClient: () => ({}) as LocalClient,
    availableModels: provider.models.map((entry) => ({
      ...entry,
      provider: provider.name,
    })),
  });
  const request = {
    model: id,
    sourceAssetId: "asset-1",
    instruction: "Make it red",
    title: "Edited image",
    outputFormat: "png",
  };
  expect(tool.schema.parse(request)).toEqual(request);
  for (const outputFormat of ["svg", "gif"])
    expect(() => tool.schema.parse({ ...request, outputFormat })).toThrow();
});

it("returns workflow insertion details from completed edits", async () => {
  const submit = vi.fn(async () => ({
    jobId: "job-1",
    canvasNodeId: "node-1",
    canvasInsertError: "Canvas was deleted",
  }));
  const result = await runImageEdit(
    {
      sourceAssetId: "asset-1",
      instruction: "Make it red",
      model: "image:model",
    },
    undefined,
    submit,
    {} as LocalClient,
  );
  expect(result).toMatchObject({
    canvasNodeId: "node-1",
    canvasInsertError: "Canvas was deleted",
  });
  expect(submit).toHaveBeenCalledWith(
    expect.not.objectContaining({ placementWidth: expect.anything() }),
  );
  expect(submit).toHaveBeenCalledWith(
    expect.objectContaining({ referenceAssetIds: ["asset-1"] }),
  );
});

it("leaves GIF defaults to the canonical queue adapter", async () => {
  const submit = vi.fn(async () => ({ jobId: "job-1", pending: true }));
  await runImageEdit(
    {
      sourceAssetId: "asset-1",
      instruction: "Animate this",
      model: "relay:gpt-image-2.6-flare",
      outputFormat: "gif",
    },
    undefined,
    submit,
    {} as LocalClient,
  );
  expect(submit).toHaveBeenCalledWith(
    expect.objectContaining({
      outputFormat: "gif",
      aspectRatio: "1600:900",
    }),
  );
});

it.each([undefined, "2:3"] as const)(
  "preserves the source ratio unless overridden by %s",
  async (aspectRatio) => {
    const submit = vi.fn(async () => ({
      jobId: "job-1",
      width: 1024,
      height: 1024,
    }));
    const result = await runImageEdit(
      {
        sourceAssetId: "asset-1",
        instruction: "Make it red",
        model: "image:model",
        resolution: "1k",
        outputFormat: "webp",
        background: "transparent",
        outputCompression: 80,
        complexity: "medium",
        ...(aspectRatio ? { aspectRatio } : {}),
      },
      undefined,
      submit,
      {} as LocalClient,
    );
    expect(result.error).toBeUndefined();
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        aspectRatio: aspectRatio ?? "1600:900",
        resolution: "1k",
        outputFormat: "webp",
        background: "transparent",
        outputCompression: 80,
        complexity: "medium",
        inputImages: ["https://example.test/source.png"],
      }),
    );
  },
);

it("keeps ZHENZHEN editing options and source aspect ratio on its independent path", async () => {
  const submit = vi.fn(async () => ({ jobId: "job-native", pending: true }));
  const result = await runImageEdit(
    {
      sourceAssetId: "asset-1",
      instruction: "Make it blue",
      model: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-sunburst",
      quality: "xhigh",
      complexity: "high",
      aspectRatio: "4:3",
    },
    undefined,
    submit,
    {} as LocalClient,
  );
  expect(result.error).toBeUndefined();
  expect(submit).toHaveBeenCalledWith(
    expect.objectContaining({
      aspectRatio: "4:3",
      quality: "xhigh",
      complexity: "high",
      inputImages: ["https://example.test/source.png"],
    }),
  );
});

it("filters models by declared edit capability and validates the edit mode", () => {
  const editable = {
    id: "relay:editable",
    displayName: "Relay image",
    provider: "relay",
    description: "Image generation",
    imageCapabilities: {
      inputModes: ["image-to-image"],
      maxInputImages: 1,
      maxOutputs: 1,
      resolutions: ["1k"],
      qualities: [],
      outputFormats: ["png", "gif"],
      inputFidelities: ["high"],
      gif: {
        modes: ["text-to-image"],
        frameCountRange: [2, 16],
        minFrameDurationMs: 20,
      },
    },
  } as const;
  const tool = createImageEditTool({
    createUserClient: () => ({}) as LocalClient,
    availableModels: [
      editable,
      {
        ...editable,
        id: "relay:text",
        description: "Editing mentioned in description",
        imageCapabilities: {
          ...editable.imageCapabilities,
          inputModes: ["text-to-image"],
        },
      },
      {
        ...editable,
        id: "relay:layer",
        imageCapabilities: {
          ...editable.imageCapabilities,
          inputModes: [],
          layerDecomposition: "dedicated-model",
        },
      },
    ],
  });
  const input = { sourceAssetId: "source", instruction: "Recolor" };
  expect(tool.schema.parse({ ...input, inputFidelity: "high" })).toMatchObject({
    model: editable.id,
    inputFidelity: "high",
  });
  for (const model of ["relay:text", "relay:layer"])
    expect(tool.schema.safeParse({ ...input, model }).success).toBe(false);
  expect(() => tool.schema.parse({ ...input, outputFormat: "gif" })).toThrow(
    /outputFormat/,
  );
});
