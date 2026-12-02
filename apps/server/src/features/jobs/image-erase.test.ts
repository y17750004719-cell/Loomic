import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { loadServerEnv } from "../../config/env.js";
import type { LocalClient } from "../../database/user.js";
import {
  eraseProvider,
  prepareEraseAssets,
  prepareExpandAssets,
  readEraseAssets,
  validateExpandAssets,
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

it("assembles asymmetric expand pixels and the outside-only selection after EXIF orientation", async () => {
  const input = await sharp({
    create: { width: 3, height: 2, channels: 3, background: "blue" },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const region = await prepareExpandAssets(input, {
    left: 1,
    top: 2,
    right: 3,
    bottom: 1,
  });
  expect([region.width, region.height]).toEqual([6, 6]);
  const decode = (url: string) =>
    sharp(Buffer.from(url.split(",")[1] ?? "", "base64"))
      .raw()
      .toBuffer();
  const [clean, marked] = await Promise.all([
    decode(region.original),
    decode(region.marked),
  ]);
  for (let y = 0; y < 6; y++) {
    for (let x = 0; x < 6; x++) {
      const index = y * 6 + x;
      const offset = index * 4;
      const inside = y >= 2 && y < 5 && x >= 1 && x < 3;
      expect(region.selection[index]).toBe(inside ? 0 : 255);
      if (inside) {
        expect(clean[offset + 2]).toBeGreaterThan(240);
        expect(clean[offset]).toBeLessThan(8);
        expect(marked.subarray(offset, offset + 4)).toEqual(
          clean.subarray(offset, offset + 4),
        );
      } else {
        expect([...clean.subarray(offset, offset + 4)]).toEqual([
          255, 255, 255, 255,
        ]);
        expect(marked[offset + 1]).toBeCloseTo(97, -1);
      }
    }
  }
  await expect(
    validateExpandAssets(input, { left: 4095, top: 0, right: 0, bottom: 0 }),
  ).rejects.toMatchObject({
    statusCode: 400,
    message: expect.stringContaining("4096"),
  });
  await expect(
    prepareExpandAssets(input, { left: 0, top: 0, right: 0, bottom: 0 }),
  ).rejects.toThrow("至少一边");
});
