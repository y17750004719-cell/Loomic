import { expect, it, vi } from "vitest";
import type { LocalClient } from "../../database/user.js";
import { runImageEdit } from "./image-edit.js";

vi.mock("./asset-service.js", () => ({
  fetchSourceAsset: vi.fn(async () => ({
    url: "https://example.test/source.png",
    title: "Source",
    width: 1600,
    height: 900,
    version: 1,
  })),
}));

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
        quality: "high",
        inputImages: ["https://example.test/source.png"],
      }),
    );
  },
);
