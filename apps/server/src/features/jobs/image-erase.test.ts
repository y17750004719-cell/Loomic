import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { loadServerEnv } from "../../config/env.js";
import type { LocalClient } from "../../database/user.js";
import {
  eraseProvider,
  prepareEraseAssets,
  readEraseAssets,
} from "./image-erase.js";

const binding = {
  connectionId: "change2pro/image-openai",
  modelId: "gpt-image-2.6-flare",
};

it("rejects an undeclared model and the right model on the wrong protocol", () => {
  const modelId = "gpt-image-other";
  const env = loadServerEnv(
    {
      providerConnections: [
        {
          providerId: "change2pro",
          connectionId: "image-openai",
          protocol: "gemini",
          capabilities: ["image"],
          enabled: true,
          apiKey: "fixture",
          models: [binding.modelId, modelId],
          baseUrl: "https://relay.test",
        },
      ],
    },
    {},
  );
  expect(() => eraseProvider(env, { ...binding, modelId })).toThrow(
    "不支持该型号",
  );
  expect(() => eraseProvider(env, binding)).toThrow("不支持该型号");
});

it("rejects mismatched, empty and opaque masks", async () => {
  const png = (width: number, channels: 3 | 4, background: string) =>
    sharp({ create: { width, height: 2, channels, background } })
      .png()
      .toBuffer();
  const original = await png(2, 3, "blue");
  await expect(
    prepareEraseAssets(original, await png(1, 4, "#00000000")),
  ).rejects.toThrow("像素尺寸");
  await expect(
    prepareEraseAssets(original, await png(2, 3, "white")),
  ).rejects.toThrow("透明 PNG");
  await expect(
    prepareEraseAssets(original, await png(2, 4, "#00000000")),
  ).rejects.toThrow("部分区域");
  await expect(
    prepareEraseAssets(original, await png(2, 4, "#ffffffff")),
  ).rejects.toThrow("部分区域");
});

it("rejects source or mask metadata from another workspace or owner", async () => {
  const env = loadServerEnv({}, {});
  const asset = {
    workspace_id: "workspace",
    created_by: "owner",
    mime_type: "image/png",
    bucket: "project-assets",
    byte_size: 40,
    object_path: "never-read",
  };
  const request = {
    canvasId: "canvas",
    sourceNodeId: "node",
    imageAssetId: "original",
    selectionAssetId: "mask",
    binding,
    note: "",
    requestId: "request",
  };
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn(),
  };
  const client = { from: () => query } as unknown as LocalClient;
  for (const row of [
    { ...asset, workspace_id: "other" },
    { ...asset, created_by: "other" },
  ]) {
    query.single.mockResolvedValue({ data: row });
    await expect(
      readEraseAssets(client, env, request, {
        workspaceId: "workspace",
        userId: "owner",
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  }
});
