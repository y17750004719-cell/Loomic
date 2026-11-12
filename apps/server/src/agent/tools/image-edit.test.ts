import { expect, it, vi } from "vitest";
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
});

it("defaults Agent GIF edits to auto size and high quality", async () => {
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
      resolution: "auto",
      quality: "high",
      outputFormat: "gif",
      ratio: "custom",
      customRatio: "1600:900",
    }),
  );
});

it.each([undefined, "portrait"] as const)(
  "preserves the source ratio unless overridden by %s",
  async (ratio) => {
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
        providerOptions: {
          openai: {
            background: "transparent",
            outputCompression: 80,
            complexity: "medium",
          },
        },
        ...(ratio ? { ratio } : {}),
      },
      undefined,
      submit,
      {} as LocalClient,
    );
    expect(result.error).toBeUndefined();
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        ratio: ratio ?? "custom",
        ...(ratio ? {} : { customRatio: "1600:900" }),
        resolution: "1k",
        outputFormat: "webp",
        providerOptions: {
          openai: {
            background: "transparent",
            outputCompression: 80,
            complexity: "medium",
          },
        },
        quality: "high",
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
      providerOptions: { zhenzhen: { size: "1600x1200", complexity: "high" } },
    },
    undefined,
    submit,
    {} as LocalClient,
  );
  expect(result.error).toBeUndefined();
  expect(submit).toHaveBeenCalledWith(
    expect.objectContaining({
      ratio: "custom",
      customRatio: "1600:900",
      quality: "xhigh",
      providerOptions: { zhenzhen: { size: "1600x1200", complexity: "high" } },
      inputImages: ["https://example.test/source.png"],
    }),
  );
});
