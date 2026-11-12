import {
  thumbnailAssetId,
  useWorkflowThumbnail,
  workflowThumbnail,
} from "@/hooks/use-workflow-thumbnail";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/components/workflow/utils/media", () => ({
  fetchAsset: vi.fn(async () => new Response(new Blob(["image"]))),
}));
vi.mock("@/lib/server-api", () => ({ uploadThumbnail: vi.fn(async () => {}) }));
import { uploadThumbnail } from "@/lib/server-api";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function renderer() {
  const close = vi.fn();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 800, height: 400, close })),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(new Blob(["placeholder"]))),
  );
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect: vi.fn(),
    drawImage,
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback) => callback(new Blob(["thumbnail"], { type: "image/webp" })),
  );
  return { close, drawImage };
}

it("fits the selected image into 400x400 and releases its bitmap", async () => {
  const { drawImage, close } = renderer();
  const nodes = [
    {
      id: "gen",
      type: "image-generator" as const,
      position: { x: 0, y: 0 },
      data: {
        label: "Image",
        currentOutputId: "selected",
        outputs: [
          {
            id: "selected",
            assetId: "asset",
            mimeType: "image/png",
            width: 800,
            height: 400,
            createdAt: "2026-11-12",
            jobId: "job",
          },
        ],
      },
    },
  ];
  expect(thumbnailAssetId(nodes)).toBe("asset");
  expect((await workflowThumbnail("token", "asset")).type).toBe("image/webp");
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 100, 400, 200);
  expect(close).toHaveBeenCalledOnce();
});

it("debounces image changes for ten seconds and uploads immediately on manual save", async () => {
  vi.useFakeTimers();
  renderer();
  vi.mocked(uploadThumbnail).mockClear();
  const nodes = (assetId: string) => [
    {
      id: "input",
      type: "image-input" as const,
      position: { x: 0, y: 0 },
      data: { label: "Input", assetId },
    },
  ];
  const hook = renderHook(
    ({ assetId }) => useWorkflowThumbnail("project", "token", nodes(assetId)),
    { initialProps: { assetId: "first" } },
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(9999);
  });
  expect(uploadThumbnail).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(uploadThumbnail).toHaveBeenCalledTimes(1);
  hook.rerender({ assetId: "second" });
  await act(async () => {
    await hook.result.current();
  });
  expect(uploadThumbnail).toHaveBeenCalledTimes(2);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(uploadThumbnail).toHaveBeenCalledTimes(2);
});
