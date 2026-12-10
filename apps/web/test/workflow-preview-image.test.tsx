import { pixelInspectionScale } from "@/components/chat/image-lightbox-viewer";
import { WorkflowPreviewImage } from "@/components/workflow/nodes/workflow-preview-image";
import type { WorkflowCanvasContextValue } from "@/components/workflow/types";
import {
  createPreviewQualityController,
  previewQuality,
} from "@/components/workflow/utils/preview-quality";
import { WorkflowCanvasContext } from "@/components/workflow/workflow-context";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const boundaries = [
  [256, 256],
  [257, 768],
  [768, 768],
  [769, 2048],
  [2048, 2048],
  [2049, 2048],
] as const;
it.each(boundaries)(
  "picks the correct tier for %d device pixels",
  (need, tier) => {
    for (const dpr of [1, 2, 3]) {
      const box = { width: need / dpr, height: need / dpr };
      expect(previewQuality(box, dpr, box)).toBe(tier);
    }
  },
);

it("accounts for letterboxing and never requests larger than the tier that fits the original", () => {
  expect(
    previewQuality({ width: 1200, height: 250 }, 1, {
      width: 100,
      height: 100,
    }),
  ).toBe(256);
  const large = { width: 3000, height: 3000 };
  expect(previewQuality(large, 2, large, 220)).toBe(256);
  expect(previewQuality(large, 2, large, 700)).toBe(768);
  expect(previewQuality(large, 2, large, 1000)).toBe(2048);
  expect(previewQuality(large, 2, large, 2048)).toBe(2048);
});

it("maps the original image pixels to device pixels, including scale beyond 8", () => {
  expect(pixelInspectionScale(6000, 300, 2)).toBe(10);
  expect(pixelInspectionScale(100, 100, 2)).toBe(0.5);
  expect(pixelInspectionScale(0, 100, 2)).toBe(1);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(nodes: string[], mimeType?: string) {
  const controller = createPreviewQualityController();
  const requests: {
    src: string;
    resolve(): void;
    reject(reason: unknown): void;
  }[] = [];
  let width = 200;
  let left = 0;
  vi.stubGlobal("IntersectionObserver", undefined);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(
    256,
  );
  vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(
    256,
  );
  vi.spyOn(
    HTMLImageElement.prototype,
    "getBoundingClientRect",
  ).mockImplementation(
    () =>
      ({
        width,
        height: width,
        left,
        top: 0,
        right: left + width,
        bottom: width,
      }) as DOMRect,
  );
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      decode() {
        const src = this.src;
        return new Promise<void>((resolve, reject) =>
          requests.push({ src, resolve, reject }),
        );
      }
    },
  );
  render(
    <WorkflowCanvasContext.Provider
      value={{ previewQuality: controller } as WorkflowCanvasContextValue}
    >
      {nodes.map((id) => (
        <WorkflowPreviewImage
          key={id}
          assetId={id}
          mimeType={mimeType}
          alt={id}
          adaptive
          imageWidth={3500}
          imageHeight={3500}
        />
      ))}
    </WorkflowCanvasContext.Provider>,
  );
  for (const id of nodes) fireEvent.load(screen.getByAltText(id));
  return {
    controller,
    requests,
    setWidth: (value: number) => {
      width = value;
    },
    moveOutside: () => {
      left = window.innerWidth + 90;
    },
    src: (id: string) => screen.getByAltText(id).getAttribute("src"),
  };
}

it("uses the original SVG URL without queuing raster tiers during zoom", async () => {
  const { controller, requests, setWidth, src } = setup(
    ["layers"],
    "image/svg+xml",
  );
  expect(src("layers")).toMatch(/\/api\/uploads\/layers\/file$/);
  await act(async () => {
    controller.start();
    setWidth(2500);
    controller.settle();
  });
  expect(requests).toHaveLength(0);
  expect(src("layers")).toMatch(/\/api\/uploads\/layers\/file$/);
});

it("keeps the displayed src during motion and when replacement decoding fails", async () => {
  const { controller, requests, setWidth, src } = setup(["left"]);
  expect(src("left")).toContain("size=256");
  await act(async () => {
    controller.start();
    setWidth(900);
  });
  expect(requests).toHaveLength(0);
  await act(async () => controller.settle());
  expect(requests[0]?.src).toContain("size=2048");
  expect(src("left")).toContain("size=256");
  await act(async () => requests[0]?.reject(new Error("decode failed")));
  expect(src("left")).toContain("size=256");
  await act(async () => {
    controller.start();
    controller.settle();
  });
  expect(requests).toHaveLength(2);
  await act(async () => controller.start());
  await act(async () => requests[1]?.resolve());
  expect(src("left")).toContain("size=256");
});

it("caps all nodes at 2048, queues two upgrades at a time, and demotes offscreen previews", async () => {
  const { controller, requests, setWidth, moveOutside, src } = setup([
    "left",
    "right",
    "third",
  ]);
  await act(async () => {
    controller.start();
    setWidth(2500);
    controller.settle();
  });
  expect(requests).toHaveLength(2);
  expect(src("left")).toContain("size=256");
  await act(async () => requests[0]?.resolve());
  expect(src("left")).toContain("size=2048");
  expect(requests.map((r) => r.src.replace(/^.*\/uploads\//, ""))).toEqual([
    "left/preview?size=2048",
    "right/preview?size=2048",
    "third/preview?size=2048",
  ]);
  await act(async () => {
    requests[1]?.resolve();
    requests[2]?.resolve();
  });
  await act(async () => {
    controller.start();
    moveOutside();
    controller.settle();
  });
  expect(requests.slice(3).map((r) => r.src.split("?")[1])).toEqual([
    "size=768",
    "size=768",
    "size=768",
  ]);
  await act(async () => {
    for (const r of requests.slice(3)) r.resolve();
  });
  expect(src("left")).toContain("size=768");
});
